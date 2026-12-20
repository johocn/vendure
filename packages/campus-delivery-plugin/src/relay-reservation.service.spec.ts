import { describe, expect, it, vi } from 'vitest';
import {
    estimateLeg1Eta,
    lateAttribution,
    leg1LateReason,
    prepRemainingMinutes,
    RelayReservationService,
} from './relay-reservation.service';

const ctx: any = { channelId: 1, channel: { code: 'campus-a' } };

function makeSvc(opts: {
    order?: any;
    query?: any;
    riderOnlineAt?: Date | null;
    riderStatus?: string;
} = {}) {
    const connection: any = {
        getRepository: vi.fn((_ctx: any, entity: any) => ({
            findOne: vi.fn(async () => {
                const name = entity?.name ?? '';
                if (name === 'Order') return opts.order ?? null;
                return {
                    id: 9,
                    customFields: {
                        riderStatus: opts.riderStatus ?? 'approved',
                        riderOnlineAt: opts.riderOnlineAt === undefined ? new Date() : opts.riderOnlineAt,
                    },
                };
            }),
            update: vi.fn(async () => ({})),
            createQueryBuilder: vi.fn(() => ({
                leftJoin: () => ({
                    where: () => ({
                        andWhere: () => ({
                            andWhere: () => ({
                                andWhere: () => ({
                                    andWhere: () => ({
                                        andWhere: () => ({
                                            orderBy: () => ({
                                                limit: () => ({ getMany: async () => [] }),
                                            }),
                                        }),
                                    }),
                                }),
                            }),
                        }),
                    }),
                }),
            })),
        })),
        rawConnection: { query: vi.fn(async (...args: any[]) => opts.query ? opts.query(...args) : [[]]) },
    };
    const grab = { grabByRider: vi.fn().mockResolvedValue(true) } as any;
    const capacity = { listOnlineRiders: vi.fn().mockResolvedValue([]) } as any;
    const riderService = { assertApprovedRider: vi.fn().mockResolvedValue({ id: 9 }), requireApprovedRider: vi.fn().mockResolvedValue({ id: 9 }) } as any;
    const feishu = { pushEvent: vi.fn(), pushRiderGrab: vi.fn() } as any;
    return {
        svc: new RelayReservationService(connection, grab, capacity, riderService, feishu),
        connection,
        grab,
    };
}

describe('estimateLeg1Eta', () => {
    const now = new Date('2026-11-26T10:00:00+08:00');

    it('预约单未到放量窗口时 ETA 取时段开始', () => {
        const at = new Date('2026-11-26T11:00:00+08:00');
        expect(estimateLeg1Eta({ now, prepMin: 10, travelMin: 8, scheduledFor: at }))
            .toEqual({ at, source: 'slot' });
    });

    it('有骑行时间：now + 备餐 + 骑行', () => {
        const res = estimateLeg1Eta({ now, prepMin: 10, travelMin: 8 });
        expect(res.source).toBe('distance');
        expect(res.at.getTime() - now.getTime()).toBe(18 * 60_000);
    });

    it('无坐标回退 8 分钟并标记 fallback', () => {
        const res = estimateLeg1Eta({ now, prepMin: 5, travelMin: null });
        expect(res.source).toBe('fallback');
        expect(res.at.getTime() - now.getTime()).toBe(13 * 60_000);
    });

    it('骑行时间超长时封顶 40 分钟', () => {
        const res = estimateLeg1Eta({ now, prepMin: 0, travelMin: 300 });
        expect(res.at.getTime() - now.getTime()).toBe(40 * 60_000);
    });
});

describe('prepRemainingMinutes', () => {
    const cfg: any = { deliveryMinutes: 40 };

    it('待商家接单按完整备餐时长', () => {
        expect(prepRemainingMinutes({ hallStatus: 'pending_merchant' }, cfg)).toBe(17);
    });

    it('已出餐/在途不再计备餐', () => {
        expect(prepRemainingMinutes({ hallStatus: 'third_party' }, cfg)).toBe(0);
        expect(prepRemainingMinutes({ hallStatus: 'owned_dispatched' }, cfg)).toBe(0);
    });

    it('商家已接单按一半折算', () => {
        expect(prepRemainingMinutes({ hallStatus: 'accepted' }, cfg)).toBe(9);
    });
});

describe('leg1LateReason', () => {
    it('晚于截止时间归因 leg1_late', () => {
        expect(leg1LateReason({ leg1DueAt: '2026-11-26T10:00:00+08:00' }, new Date('2026-11-26T10:05:00+08:00')))
            .toBe('leg1_late');
    });

    it('无截止时间不归因', () => {
        expect(leg1LateReason({}, new Date())).toBe('');
    });
});

describe('lateAttribution（P2-2 送达分段归因，只记录不自动赔付）', () => {
    const cf = { fulfillmentRoute: 'R1', leg2DueAt: '2026-11-26T11:00:00+08:00' };

    it('取货时已判定 leg1_late 的保留原判', () => {
        expect(lateAttribution({ ...cf, leg1LateReason: 'leg1_late' }, new Date('2026-11-26T12:00:00+08:00')))
            .toBe('leg1_late');
    });

    it('交接等待已判定的保留 handover_wait', () => {
        expect(lateAttribution({ ...cf, leg1LateReason: 'handover_wait' }, new Date('2026-11-26T12:00:00+08:00')))
            .toBe('handover_wait');
    });

    it('前段未迟到但送达超 leg2DueAt → leg2_late', () => {
        expect(lateAttribution(cf, new Date('2026-11-26T11:05:00+08:00'))).toBe('leg2_late');
    });

    it('送达未超过第二段截止不归因', () => {
        expect(lateAttribution(cf, new Date('2026-11-26T10:50:00+08:00'))).toBe('');
    });

    it('非接力单/无截止时间不归因', () => {
        expect(lateAttribution({ fulfillmentRoute: 'R3', leg2DueAt: cf.leg2DueAt }, new Date('2026-11-26T12:00:00+08:00')))
            .toBe('');
        expect(lateAttribution({ fulfillmentRoute: 'R1' }, new Date('2026-11-26T12:00:00+08:00'))).toBe('');
    });
});

describe('RelayReservationService.reserve', () => {
    const baseOrder = (cf: any) => ({
        id: 1,
        code: 'A1',
        channels: [{ id: 1 }],
        customFields: {
            fulfillmentRoute: 'R1',
            hallStatus: 'pending_merchant',
            handoverPointLat: 30.1,
            handoverPointLng: 120.1,
            storeLat: 30.2,
            storeLng: 120.2,
            ...cf,
        },
    });

    it('他人有效预约时拒绝', async () => {
        const { svc } = makeSvc({
            order: baseOrder({
                relayReservedRiderId: '88',
                relayReserveExpireAt: new Date(Date.now() + 10 * 60_000),
            }),
        });
        await expect(svc.reserve(ctx, 1 as any)).rejects.toThrow('已被其他骑手预约');
    });

    it('ETA 未进入窗口时拒绝', async () => {
        const { svc } = makeSvc({
            order: baseOrder({
                // 预约时段在 1 小时后：ETA 取 slot，远超 15 分钟窗口
                scheduledFor: new Date(Date.now() + 60 * 60_000),
            }),
        });
        await expect(svc.reserve(ctx, 1 as any)).rejects.toThrow('还没到预约时间');
    });

    it('窗口内预约成功并落库', async () => {
        const { svc, connection } = makeSvc({
            // 商家已接单（备餐剩一半）+ 门店距交接点约 700m → ETA 落在 15 分钟窗口内
            order: baseOrder({
                hallStatus: 'accepted',
                storeLat: 30.105,
                storeLng: 120.105,
            }),
            query: async () => [[{ id: 1 }]],
        });
        const res = await svc.reserve(ctx, 1 as any);
        expect(res.ok).toBe(true);
        const updateCall = connection.rawConnection.query.mock.calls.find((c: any[]) => String(c[0]).includes('UPDATE'));
        expect(updateCall).toBeTruthy();
        expect(String(updateCall[0])).toContain('"customFieldsRelayreservedriderid"');
    });
});

describe('RelayReservationService.computeLeg1Eta', () => {
    it('ETA 落库 leg1EtaAt/leg1EtaSource（看板、报表、骑手卡片共用口径）', async () => {
        const { svc, connection } = makeSvc({});
        const order: any = {
            id: 3,
            customFields: {
                hallStatus: 'accepted',
                storeLat: 30.105,
                storeLng: 120.105,
                handoverPointLat: 30.1,
                handoverPointLng: 120.1,
            },
        };
        const eta = await svc.computeLeg1Eta(ctx, order, null, new Date('2026-11-26T10:00:00+08:00'));
        expect(eta?.source).toBe('distance');
        const repoWithUpdate = connection.getRepository.mock.results
            .map((r: any) => r.value)
            .find((r: any) => r?.update?.mock?.calls?.length);
        expect(repoWithUpdate.update).toHaveBeenCalledWith(3, {
            customFields: { leg1EtaAt: eta!.at, leg1EtaSource: 'distance' },
        });
    });

    it('已到交接点（handoverAt 有值）→ 返回 null 且不落库', async () => {
        const { svc, connection } = makeSvc({});
        const eta = await svc.computeLeg1Eta(
            ctx,
            { id: 4, customFields: { handoverAt: new Date() } } as any,
            null,
        );
        expect(eta).toBeNull();
        expect(connection.getRepository.mock.results.every(
            (r: any) => !r.value?.update?.mock?.calls?.length,
        )).toBe(true);
    });
});

describe('RelayReservationService.board（P1 看板透传）', () => {
    function makeBoardSvc(candidates: any[], arrived: any[]) {
        let call = 0;
        const qb: any = {
            leftJoin: vi.fn(() => qb),
            where: vi.fn(() => qb),
            andWhere: vi.fn(() => qb),
            orderBy: vi.fn(() => qb),
            limit: vi.fn(() => qb),
            getMany: vi.fn(async () => (call++ === 0 ? candidates : arrived)),
        };
        const connection: any = {
            getRepository: vi.fn((_ctx: any, entity: any) => {
                if ((entity?.name ?? '') === 'Order') {
                    return {
                        createQueryBuilder: vi.fn(() => qb),
                        update: vi.fn(async () => ({})),
                        findOne: vi.fn(async () => null),
                    };
                }
                return { findOne: vi.fn(async () => null) };
            }),
            rawConnection: { query: vi.fn(async () => [[]]) },
        };
        const riderService = { assertApprovedRider: vi.fn().mockResolvedValue({ id: 9 }), requireApprovedRider: vi.fn().mockResolvedValue({ id: 9 }) };
        return new RelayReservationService(connection, {} as any, {} as any, riderService as any);
    }
    const baseCf = {
        fulfillmentRoute: 'R1', handoverPointName: '东门岗亭', handoverPointAddress: '东门内 50 米',
        handoverPointLat: 30.1, handoverPointLng: 120.1, storeLat: 30.105, storeLng: 120.105,
        buildingId: '3', campusZone: '东区', tip: 200,
    };
    const candidate = {
        id: 101, code: 'C1', total: 2600, shipping: 300, createdAt: new Date(),
        customFields: { ...baseCf, hallStatus: 'accepted', handoverSlot: 'A-01' },
    };
    const arrived = {
        id: 102, code: 'C2', total: 1800, shipping: 300, createdAt: new Date(),
        customFields: {
            ...baseCf, hallStatus: 'open', handoverAt: new Date(), handoverSlot: 'B-02',
            relayReservedRiderId: '9', relayReserveExpireAt: new Date(Date.now() + 10 * 60_000),
        },
    };

    it('候选单与已到货预约单都透出格口号；本人已预约单置顶', async () => {
        const svc = makeBoardSvc([candidate], [arrived]);
        const rows = await svc.board(ctx);
        expect(rows).toHaveLength(2);
        expect(rows[0]).toMatchObject({
            id: 102, reservedByMe: true, arrived: true, handoverSlot: 'B-02',
        });
        expect(rows[1]).toMatchObject({
            id: 101, reservedByMe: false, arrived: false, handoverSlot: 'A-01',
        });
    });

    it('被其他骑手有效预约的单不进入公共看板', async () => {
        const svc = makeBoardSvc([{
            ...candidate,
            customFields: {
                ...candidate.customFields,
                relayReservedRiderId: '88',
                relayReserveExpireAt: new Date(Date.now() + 10 * 60_000),
            },
        }], []);
        await expect(svc.board(ctx)).resolves.toEqual([]);
    });
});

describe('RelayReservationService.assignReservedOnArrival', () => {
    const arrivedOrder = (cf: any) => ({
        id: 2,
        code: 'A2',
        customFields: {
            hallStatus: 'open',
            relayReservedRiderId: '9',
            relayReserveExpireAt: new Date(Date.now() + 5 * 60_000),
            ...cf,
        },
    });

    it('预约有效且骑手在线：直接指派并记录兑现时间', async () => {
        const { svc, grab, connection } = makeSvc({ order: arrivedOrder({}) });
        const ok = await svc.assignReservedOnArrival(ctx, 2);
        expect(ok).toBe(true);
        expect(grab.grabByRider).toHaveBeenCalledWith(ctx, 2, { id: 9 });
        const cas = connection.rawConnection.query.mock.calls.find((c: any[]) =>
            String(c[0]).includes('"customFieldsRelayacceptedat"'));
        expect(cas).toBeTruthy();
    });

    it('预约过期：清预约并落回大厅', async () => {
        const { svc, grab, connection } = makeSvc({
            order: arrivedOrder({ relayReserveExpireAt: new Date(Date.now() - 60_000) }),
        });
        const ok = await svc.assignReservedOnArrival(ctx, 2);
        expect(ok).toBe(false);
        expect(grab.grabByRider).not.toHaveBeenCalled();
        expect(connection.rawConnection.query.mock.calls.some((c: any[]) =>
            String(c[0]).includes('"customFieldsRelayreservedriderid" = NULL'))).toBe(true);
    });

    it('骑手离线：释放预约并告警', async () => {
        const { svc, grab } = makeSvc({
            order: arrivedOrder({}),
            riderOnlineAt: new Date(Date.now() - 30 * 60_000),
        });
        const ok = await svc.assignReservedOnArrival(ctx, 2);
        expect(ok).toBe(false);
        expect(grab.grabByRider).not.toHaveBeenCalled();
    });
});
