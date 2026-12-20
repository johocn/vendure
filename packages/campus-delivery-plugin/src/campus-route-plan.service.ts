import { Injectable } from '@nestjs/common';
import { ID, Order, RequestContext, TransactionalConnection } from '@vendure/core';
import { RiderService } from './rider.service';
import { RiderOpsService } from './rider-ops.service';
import { planRouteWithDistances, RoutePlanOrder, RoutePlanResult, RoutePoint } from './route-plan';
import { tencentDistanceMatrix } from './tencent-distance-matrix';
import { tencentRoutePolyline } from './tencent-route';

/** 全程路线折线：source=tencent 为真实路网，straight 为停靠点直线回退 */
export interface RouteTrackResult {
    points: Array<{ lat: number; lng: number }>;
    source: 'tencent' | 'straight';
}

/**
 * 多单路径排序（先取后送）服务。
 *
 * 取货/送达点解析直接复用 RiderOpsService.riderNav，确保排序结果与骑手手动点导航
 * 看到的目标点完全一致（含接力段位、交接点、店铺快照坐标）。
 * 任一单解析失败（状态已变化/缺坐标）只跳过该单，不影响整体规划。
 */
@Injectable()
export class CampusRoutePlanService {
    constructor(
        private readonly connection: TransactionalConnection,
        private readonly riderService: RiderService,
        private readonly riderOps: RiderOpsService,
    ) {}

    async planForRider(
        ctx: RequestContext,
        opts: { groupId?: ID | null; orderIds?: ID[] | null } = {},
    ): Promise<RoutePlanResult> {
        // 路线规划属于在途履约（我的任务排序/全程导航），不因信用分或合规阻断而失败
        const rider = await this.riderService.requireApprovedRider(ctx);
        const qb = this.connection
            .getRepository(ctx, Order)
            .createQueryBuilder('order')
            .where('order.customFields.deliveryStaffId = :rid', { rid: String(rider.id) })
            .andWhere('order.customFields.deliveryStatus IN (:...st)', { st: ['assigned', 'in_progress'] })
            .andWhere('order.state <> :cancelled', { cancelled: 'Cancelled' })
            .orderBy('order.createdAt', 'ASC');

        if (opts.orderIds?.length) {
            const ids = opts.orderIds.map(id => Number(id)).filter(id => Number.isFinite(id));
            qb.andWhere('order.id IN (:...ids)', { ids: ids.length ? ids : [-1] });
        } else if (opts.groupId != null && String(opts.groupId) !== '') {
            qb.andWhere('order.customFields.routeGroupId = :gid', { gid: String(opts.groupId) });
        }

        const orders = await qb.getMany();
        const deadlineBySlot = await this.loadSlotDeadlines(orders);
        const inputs: RoutePlanOrder[] = [];

        for (const order of orders) {
            const cf = (order.customFields ?? {}) as any;
            const deliveryStatus = String(cf.deliveryStatus ?? '') as 'assigned' | 'in_progress';
            let nav: Awaited<ReturnType<RiderOpsService['riderNav']>>;
            try {
                nav = await this.riderOps.riderNav(ctx, order.id);
            } catch {
                inputs.push({
                    orderId: String(order.id),
                    orderCode: order.code,
                    deliveryStatus,
                    leg: 1,
                    pickup: null,
                    dropoff: null,
                    pickupMissingReason: '订单状态已变化，请刷新任务列表',
                });
                continue;
            }

            const leg: 1 | 2 = Number(nav.leg) === 2 ? 2 : 1;
            const relay = leg === 2 || ['R1', 'R2'].includes(String(nav.fulfillmentRoute ?? ''));
            const store = toPoint(nav.storeLat, nav.storeLng, nav.storeName, nav.storeAddress, '取货店铺');
            const handover = toPoint(
                nav.handoverPointLat,
                nav.handoverPointLng,
                nav.handoverPointName,
                nav.handoverPointAddress,
                '交接点',
            );
            const building = toPoint(nav.buildingLat, nav.buildingLng, nav.buildingName, nav.buildingDetail, '收货点');

            const secondLeg = leg === 2;
            const pickup = secondLeg ? handover : store;
            const dropoff = relay && !secondLeg ? handover : building;

            inputs.push({
                orderId: String(order.id),
                orderCode: order.code,
                deliveryStatus,
                leg,
                pickup,
                dropoff,
                urged: !!(cf as any).urged,
                deadlineAt: deadlineBySlot.get(String(cf.deliverySlotId ?? '')) ?? null,
                pickupMissingReason: secondLeg ? '接力单缺交接点坐标' : '缺取货店铺坐标',
                dropoffMissingReason: relay && !secondLeg ? '接力单缺交接点坐标' : '缺收货楼栋坐标',
            });
        }

        // 真实路网矩阵（腾讯骑行）；Key 缺失/超时/异常自动回退直线距离，不影响出结果
        const plan = await planRouteWithDistances(inputs, {}, tencentDistanceMatrix);
        await this.persistSeq(ctx, orders, plan);
        return plan;
    }

    /**
     * 全程路线折线：先按先取后送排序，再把停靠点串成一条完整路径。
     * 腾讯骑行不支持多途经点，按相邻停靠点逐段拼接；任一段失败回退直线连线。
     */
    async trackForRider(
        ctx: RequestContext,
        opts: { groupId?: ID | null; orderIds?: ID[] | null } = {},
    ): Promise<RouteTrackResult> {
        const plan = await this.planForRider(ctx, opts);
        const stops = plan.stops.map(stop => ({ lat: stop.lat, lng: stop.lng }));
        if (stops.length < 2) return { points: stops, source: 'straight' };
        const polyline = await tencentRoutePolyline(stops);
        if (polyline && polyline.length >= 2) return { points: polyline, source: 'tencent' };
        return { points: stops, source: 'straight' };
    }

    /** 顺序回写：任务列表按 pickupSeq/dropoffSeq 排序；跳过/已完成的单置空，避免残留旧顺序 */
    private async persistSeq(ctx: RequestContext, orders: Order[], plan: RoutePlanResult): Promise<void> {
        const pickup = new Map<string, number>();
        const dropoff = new Map<string, number>();
        for (const stop of plan.stops) {
            for (const op of stop.ops) {
                if (op.kind === 'pickup') pickup.set(op.orderId, stop.seq);
                else dropoff.set(op.orderId, stop.seq);
            }
        }
        try {
            const repo = this.connection.getRepository(ctx, Order);
            for (const order of orders) {
                const cf = (order.customFields ?? {}) as any;
                const p = pickup.get(String(order.id)) ?? null;
                const d = dropoff.get(String(order.id)) ?? null;
                if (cf.pickupSeq === p && cf.dropoffSeq === d) continue;
                await repo.update(order.id, { customFields: { pickupSeq: p, dropoffSeq: d } } as any);
            }
        } catch {
            // 顺序仅用于排序展示：写入失败不影响路线结果
        }
    }

    /** 送达时段截止：delivery_slot 结束时间（Asia/Shanghai）；表缺失/查询失败则返回空表不启用约束 */
    private async loadSlotDeadlines(orders: Order[]): Promise<Map<string, number>> {
        const ids = [...new Set(
            orders
                .map(o => Number((o.customFields as any)?.deliverySlotId))
                .filter(id => Number.isInteger(id) && id > 0),
        )];
        const deadlines = new Map<string, number>();
        if (!ids.length) return deadlines;
        try {
            const raw = await this.connection.rawConnection.query(
                'SELECT id, "slotDate"::text AS "slotDate", "endTime" AS "endTime" FROM delivery_slot WHERE id = ANY($1::int[])',
                [ids],
            );
            const rows: any[] = Array.isArray(raw?.[0]) && Array.isArray(raw?.[1]) ? raw[0] : raw;
            for (const row of rows ?? []) {
                const end = String(row?.endTime ?? '').trim();
                if (!end) continue;
                const normalEnd = /^\d{2}:\d{2}$/.test(end) ? `${end}:00` : end;
                const at = Date.parse(`${String(row?.slotDate)}T${normalEnd}+08:00`);
                if (Number.isFinite(at)) deadlines.set(String(row?.id), at);
            }
        } catch {
            // delivery_slot 不存在或字段异常：只放弃时段约束，不阻断路线规划
        }
        return deadlines;
    }
}

function toPoint(
    lat: unknown,
    lng: unknown,
    name: unknown,
    address: unknown,
    fallbackName: string,
): RoutePoint | null {
    const la = Number(lat);
    const ln = Number(lng);
    if (!Number.isFinite(la) || !Number.isFinite(ln) || (la === 0 && ln === 0)) return null;
    return {
        name: String(name ?? '').trim() || fallbackName,
        address: address == null ? null : String(address),
        lat: la,
        lng: ln,
    };
}
