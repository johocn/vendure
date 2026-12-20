import { describe, expect, it, vi } from 'vitest';
import { CampusRoutePlanService } from './campus-route-plan.service';
import { tencentRoutePolyline } from './tencent-route';

// 单测不打腾讯地图接口：矩阵一律返回 null，规划器回退直线距离；折线默认失败回退直线
vi.mock('./tencent-distance-matrix', () => ({
    tencentDistanceMatrix: vi.fn(async () => null),
}));
vi.mock('./tencent-route', () => ({
    tencentRoutePolyline: vi.fn(async () => null),
}));

const mockPolyline = vi.mocked(tencentRoutePolyline);

function makeService(orders: any[], navs: Record<string, any>) {
    const qb: any = {
        where: vi.fn(() => qb),
        andWhere: vi.fn(() => qb),
        orderBy: vi.fn(() => qb),
        getMany: vi.fn().mockResolvedValue(orders),
    };
    const repo: any = {
        createQueryBuilder: () => qb,
        update: vi.fn().mockResolvedValue({}),
    };
    const connection: any = {
        getRepository: vi.fn(() => repo),
        rawConnection: { query: vi.fn().mockResolvedValue([]) },
    };
    const riderService: any = {
        assertApprovedRider: vi.fn().mockResolvedValue({ id: 9 }),
        requireApprovedRider: vi.fn().mockResolvedValue({ id: 9 }),
    };
    const riderOps: any = {
        riderNav: vi.fn(async (_ctx: any, orderId: any) => {
            const nav = navs[String(orderId)];
            if (nav instanceof Error) throw nav;
            if (!nav) throw new Error('not found');
            return nav;
        }),
    };
    const svc = new CampusRoutePlanService(connection, riderService, riderOps);
    return { svc, qb, riderOps, connection, repo };
}

const navR3 = {
    orderId: 1,
    orderCode: 'A001',
    storeName: '一食堂',
    storeAddress: '东门 1 号楼',
    storeLat: 30.0,
    storeLng: 120.0,
    buildingName: '3 号楼',
    buildingDetail: '302',
    buildingLat: 30.01,
    buildingLng: 120.01,
    fulfillmentRoute: 'R3',
    isSecondLeg: false,
    leg: 1,
    handoverPointName: null,
    handoverPointAddress: null,
    handoverPointLat: null,
    handoverPointLng: null,
    deliveryStatus: 'assigned',
};

function order(id: number, cf: any) {
    return { id, code: `A00${id}`, customFields: cf };
}

describe('CampusRoutePlanService.planForRider', () => {
    it('R3 直达单：店铺取货 → 楼栋送达', async () => {
        const { svc } = makeService([order(1, { deliveryStatus: 'assigned', fulfillmentRoute: 'R3' })], {
            '1': navR3,
        });
        const plan = await svc.planForRider({} as any);
        expect(plan.stops).toHaveLength(2);
        expect(plan.stops[0].ops[0]).toMatchObject({ orderId: '1', kind: 'pickup' });
        expect(plan.stops[1].ops[0]).toMatchObject({ orderId: '1', kind: 'dropoff' });
    });

    it('R1 第一段：店铺取货 → 交接点送达', async () => {
        const nav = {
            ...navR3,
            fulfillmentRoute: 'R1',
            handoverPointName: '东门交接点',
            handoverPointAddress: '东门',
            handoverPointLat: 30.005,
            handoverPointLng: 120.005,
        };
        const { svc } = makeService([order(1, { deliveryStatus: 'assigned', fulfillmentRoute: 'R1' })], { '1': nav });
        const plan = await svc.planForRider({} as any);
        expect(plan.stops).toHaveLength(2);
        expect(plan.stops[1].name).toBe('东门交接点');
    });

    it('R1 第二段（已取货）：只剩交接点 → 楼栋的送达', async () => {
        const nav = {
            ...navR3,
            fulfillmentRoute: 'R1',
            leg: 2,
            isSecondLeg: true,
            storeName: null,
            storeLat: null,
            storeLng: null,
            handoverPointName: '东门交接点',
            handoverPointAddress: '东门',
            handoverPointLat: 30.005,
            handoverPointLng: 120.005,
            deliveryStatus: 'in_progress',
        };
        const { svc } = makeService([order(1, { deliveryStatus: 'in_progress', fulfillmentRoute: 'R1' })], { '1': nav });
        const plan = await svc.planForRider({} as any);
        expect(plan.stops).toHaveLength(1);
        expect(plan.stops[0].ops).toHaveLength(1);
        expect(plan.stops[0].ops[0].kind).toBe('dropoff');
        expect(plan.stops[0].name).toBe('3 号楼');
    });

    it('缺店铺坐标：跳过并给出原因', async () => {
        const nav = { ...navR3, storeLat: null, storeLng: null };
        const { svc } = makeService([order(1, { deliveryStatus: 'assigned', fulfillmentRoute: 'R3' })], { '1': nav });
        const plan = await svc.planForRider({} as any);
        expect(plan.skipped).toEqual([{ orderId: '1', orderCode: 'A001', reason: '缺取货店铺坐标' }]);
        expect(plan.source).toBe('empty');
    });

    it('导航解析失败（状态已变化）：跳过该单，不影响其他单', async () => {
        const { svc } = makeService(
            [
                order(1, { deliveryStatus: 'assigned', fulfillmentRoute: 'R3' }),
                order(2, { deliveryStatus: 'assigned', fulfillmentRoute: 'R3' }),
            ],
            { '1': new Error('forbidden'), '2': { ...navR3, orderId: 2, orderCode: 'A002' } },
        );
        const plan = await svc.planForRider({} as any);
        expect(plan.skipped).toEqual([{ orderId: '1', orderCode: 'A001', reason: '订单状态已变化，请刷新任务列表' }]);
        expect(plan.stops.length).toBe(2);
    });

    it('只查询本骑手 assigned/in_progress 单，并按 groupId 过滤', async () => {
        const { svc, qb } = makeService([], {});
        await svc.planForRider({} as any, { groupId: 'g-1' });
        const sql = [...qb.where.mock.calls, ...qb.andWhere.mock.calls].map((c: any[]) => String(c[0])).join('\n');
        expect(sql).toContain('deliveryStaffId');
        expect(sql).toContain('deliveryStatus');
        expect(sql).toContain('routeGroupId');
    });

    it('按 delivery_slot 结束时间输出超时分钟（已过截止时段）', async () => {
        const { svc, connection } = makeService(
            [order(1, { deliveryStatus: 'in_progress', fulfillmentRoute: 'R3', deliverySlotId: 7 })],
            { '1': { ...navR3, deliveryStatus: 'in_progress' } },
        );
        connection.rawConnection.query.mockResolvedValue([
            { id: 7, slotDate: '2020-01-01', endTime: '10:00' },
        ]);
        const plan = await svc.planForRider({} as any);
        expect(plan.stops).toHaveLength(1);
        expect(plan.stops[0].lateMin).toBeGreaterThan(0);
    });

    it('delivery_slot 查询失败时放弃时段约束，仍正常出路线', async () => {
        const { svc, connection } = makeService(
            [order(1, { deliveryStatus: 'in_progress', fulfillmentRoute: 'R3', deliverySlotId: 7 })],
            { '1': { ...navR3, deliveryStatus: 'in_progress' } },
        );
        connection.rawConnection.query.mockRejectedValue(new Error('relation missing'));
        const plan = await svc.planForRider({} as any);
        expect(plan.stops).toHaveLength(1);
        expect(plan.stops[0].lateMin).toBe(0);
    });

    it('规划后回写 pickupSeq/dropoffSeq，供任务列表排序', async () => {
        const { svc, repo } = makeService(
            [order(1, { deliveryStatus: 'assigned', fulfillmentRoute: 'R3' })],
            { '1': navR3 },
        );
        await svc.planForRider({} as any);
        expect(repo.update).toHaveBeenCalledTimes(1);
        const [id, patch] = repo.update.mock.calls[0];
        expect(id).toBe(1);
        expect(patch.customFields).toMatchObject({ pickupSeq: 1, dropoffSeq: 2 });
    });

    it('无法规划的订单 seq 置空，避免残留旧顺序', async () => {
        const { svc, repo } = makeService(
            [order(1, { deliveryStatus: 'assigned', fulfillmentRoute: 'R3' })],
            { '1': { ...navR3, storeLat: null, storeLng: null } },
        );
        await svc.planForRider({} as any);
        expect(repo.update).toHaveBeenCalledWith(1, {
            customFields: { pickupSeq: null, dropoffSeq: null },
        });
    });
});

describe('CampusRoutePlanService.trackForRider', () => {
    it('腾讯骑行折线可用：返回完整路网路径', async () => {
        mockPolyline.mockResolvedValueOnce([
            { lat: 30, lng: 120 },
            { lat: 30.005, lng: 120.005 },
            { lat: 30.01, lng: 120.01 },
        ]);
        const { svc } = makeService(
            [order(1, { deliveryStatus: 'assigned', fulfillmentRoute: 'R3' })],
            { '1': navR3 },
        );
        const track = await svc.trackForRider({} as any, { groupId: 'g-1' });
        expect(track.source).toBe('tencent');
        expect(track.points).toHaveLength(3);
        // 折线按「先取后送」站序取坐标
        expect(mockPolyline).toHaveBeenLastCalledWith([
            { lat: 30, lng: 120 },
            { lat: 30.01, lng: 120.01 },
        ]);
    });

    it('折线取不到（接口失败/缺点）回退停靠点直线连线', async () => {
        mockPolyline.mockResolvedValueOnce(null);
        const { svc } = makeService(
            [order(1, { deliveryStatus: 'assigned', fulfillmentRoute: 'R3' })],
            { '1': navR3 },
        );
        const track = await svc.trackForRider({} as any);
        expect(track).toEqual({
            points: [
                { lat: 30, lng: 120 },
                { lat: 30.01, lng: 120.01 },
            ],
            source: 'straight',
        });
    });
});
