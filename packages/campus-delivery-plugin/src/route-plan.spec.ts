import { describe, expect, it } from 'vitest';
import { planRoute, planRouteWithDistances, RoutePlanOrder, RoutePlanResult } from './route-plan';

function pt(lat: number, lng: number, name = '点') {
    return { name, lat, lng, address: null };
}

function order(partial: Partial<RoutePlanOrder> & { orderId: string }): RoutePlanOrder {
    return {
        orderCode: partial.orderId,
        deliveryStatus: 'assigned',
        leg: 1,
        pickup: null,
        dropoff: null,
        ...partial,
    };
}

/** 某订单某类操作在结果中的站序（1 起），找不到返回 -1 */
function seqOf(plan: RoutePlanResult, orderId: string, kind: 'pickup' | 'dropoff'): number {
    const stop = plan.stops.find(s => s.ops.some(o => o.orderId === orderId && o.kind === kind));
    return stop ? stop.seq : -1;
}

describe('planRoute', () => {
    it('无单时返回 empty，不报错', () => {
        const plan = planRoute([]);
        expect(plan.source).toBe('empty');
        expect(plan.stops).toEqual([]);
        expect(plan.totalDistanceM).toBe(0);
    });

    it('两单：每单取货站都早于自己的送达站（先取后送）', () => {
        const plan = planRoute([
            order({ orderId: '1', pickup: pt(30.000, 120.000, 'A店'), dropoff: pt(30.010, 120.010, '3号楼') }),
            order({ orderId: '2', pickup: pt(30.001, 120.001, 'B店'), dropoff: pt(30.011, 120.011, '4号楼') }),
        ]);
        expect(plan.source).toBe('dp');
        expect(plan.stops).toHaveLength(4);
        for (const id of ['1', '2']) {
            const pick = seqOf(plan, id, 'pickup');
            const drop = seqOf(plan, id, 'dropoff');
            expect(pick).toBeGreaterThan(0);
            expect(drop).toBeGreaterThan(pick);
        }
    });

    it('同坐标停靠合并：两个订单同楼栋只停一次，操作各自保留', () => {
        const plan = planRoute([
            order({ orderId: '1', pickup: pt(30.000, 120.000, 'A店'), dropoff: pt(30.010, 120.010, '3号楼') }),
            order({ orderId: '2', pickup: pt(30.002, 120.002, 'B店'), dropoff: pt(30.010, 120.010, '3号楼') }),
        ]);
        expect(plan.stops).toHaveLength(3);
        const merged = plan.stops.find(s => s.name === '3号楼');
        expect(merged?.ops.filter(o => o.kind === 'dropoff').map(o => o.orderId).sort()).toEqual(['1', '2']);
    });

    it('接力同交接点：第一段送达与第二段取货合并为一站，且第二段取货早于其送达', () => {
        const handover = pt(30.005, 120.005, '东门交接点');
        const plan = planRoute([
            order({ orderId: '1', leg: 1, pickup: pt(30.000, 120.000, 'A店'), dropoff: handover }),
            order({
                orderId: '2', leg: 2,
                pickup: handover,
                dropoff: pt(30.020, 120.020, '7号楼'),
            }),
        ]);
        const merged = plan.stops.find(s => s.name === '东门交接点');
        expect(merged?.ops).toHaveLength(2);
        const handoverSeq = merged!.seq;
        expect(seqOf(plan, '1', 'dropoff')).toBe(handoverSeq);
        expect(seqOf(plan, '2', 'pickup')).toBe(handoverSeq);
        expect(seqOf(plan, '2', 'dropoff')).toBeGreaterThan(handoverSeq);
    });

    it('已取货单只保留送达停靠，不再出现取货站', () => {
        const plan = planRoute([
            order({ orderId: '1', deliveryStatus: 'in_progress', pickup: pt(30, 120), dropoff: pt(30.01, 120.01, '3号楼') }),
        ]);
        expect(plan.stops).toHaveLength(1);
        expect(plan.stops[0].ops).toHaveLength(1);
        expect(plan.stops[0].ops[0].kind).toBe('dropoff');
    });

    it('缺取货坐标的单跳过并给出原因，不阻断其余单', () => {
        const plan = planRoute([
            order({ orderId: '1', pickup: null, dropoff: pt(30.01, 120.01, '3号楼'), pickupMissingReason: '缺取货店铺坐标' }),
            order({ orderId: '2', pickup: pt(30, 120, 'A店'), dropoff: pt(30.01, 120.01, '3号楼') }),
        ]);
        expect(plan.skipped).toEqual([{ orderId: '1', orderCode: '1', reason: '缺取货店铺坐标' }]);
        expect(plan.stops.some(s => s.ops.some(o => o.orderId === '1'))).toBe(false);
        expect(plan.stops.some(s => s.ops.some(o => o.orderId === '2'))).toBe(true);
    });

    it('全部单缺坐标时返回 empty + skipped', () => {
        const plan = planRoute([order({ orderId: '1', pickup: null, dropoff: null })]);
        expect(plan.source).toBe('empty');
        expect(plan.skipped).toHaveLength(1);
    });

    it('催单优先：催单站略远时仍排到更近的非催单站之前', () => {
        // 起点 (0,0)：A ≈ 724m 且催单，B ≈ 695m 未催单；无催单权重时会先 B
        const plan = planRoute(
            [
                order({ orderId: 'A', deliveryStatus: 'in_progress', urged: true, pickup: pt(0, 0), dropoff: pt(0.0050, 0, 'A楼') }),
                order({ orderId: 'B', deliveryStatus: 'in_progress', pickup: pt(0, 0), dropoff: pt(0.0048, 0, 'B楼') }),
            ],
            { start: { lat: 0, lng: 0 } },
        );
        expect(plan.stops[0].name).toBe('A楼');
    });

    it('超过 DP 上限（20 站）仍满足先取后送，且使用贪心近似解', () => {
        const orders: RoutePlanOrder[] = [];
        for (let i = 0; i < 10; i++) {
            orders.push(order({
                orderId: String(i),
                pickup: pt(30 + i * 0.001, 120, `店${i}`),
                dropoff: pt(30.02 + i * 0.001, 120.01, `楼${i}`),
            }));
        }
        const plan = planRoute(orders);
        expect(plan.source).toBe('greedy_2opt');
        expect(plan.stops).toHaveLength(20);
        for (let i = 0; i < 10; i++) {
            expect(seqOf(plan, String(i), 'dropoff')).toBeGreaterThan(seqOf(plan, String(i), 'pickup'));
        }
    });

    it('ETA 单调不减，总距离与预估时长为正', () => {
        const plan = planRoute([
            order({ orderId: '1', pickup: pt(30.000, 120.000), dropoff: pt(30.010, 120.010) }),
            order({ orderId: '2', pickup: pt(30.002, 120.002), dropoff: pt(30.012, 120.012) }),
        ]);
        for (let i = 1; i < plan.stops.length; i++) {
            expect(plan.stops[i].etaMin).toBeGreaterThanOrEqual(plan.stops[i - 1].etaMin);
        }
        expect(plan.totalDistanceM).toBeGreaterThan(0);
        expect(plan.estMinutes).toBeGreaterThan(0);
    });

    it('(0,0) 坐标视为无效点，由调用方判定缺点', () => {
        const plan = planRoute([
            order({ orderId: '1', pickup: pt(0, 0), dropoff: pt(30.01, 120.01) }),
        ]);
        // 规划器本身不判 (0,0)；服务层 toPoint 已过滤，这里只确认不抛错
        expect(plan.stops.length).toBeGreaterThan(0);
    });
});

describe('planRoute 时段截止', () => {
    it('临近截止的远单排到更近的无截止单之前，且未超时 lateMin=0', () => {
        const now = Date.parse('2026-11-25T12:00:00+08:00');
        // 起点 (0,0)：A ≈ 867m 且有截止（4 分钟），B ≈ 578m 无截止
        // A 更远，但超时惩罚会把它拉前；到达约 3.5 分钟，仍未超时
        const plan = planRoute(
            [
                order({
                    orderId: 'A', deliveryStatus: 'in_progress',
                    deadlineAt: now + 4 * 60_000,
                    pickup: pt(0, 0), dropoff: pt(0.0060, 0, 'A楼'),
                }),
                order({
                    orderId: 'B', deliveryStatus: 'in_progress',
                    pickup: pt(0, 0), dropoff: pt(0.0040, 0, 'B楼'),
                }),
            ],
            { start: { lat: 0, lng: 0 }, now },
        );
        expect(plan.stops[0].name).toBe('A楼');
        expect(plan.stops[0].lateMin).toBe(0);
    });

    it('无法按时到达时输出超时分钟数', () => {
        const now = Date.parse('2026-11-25T12:00:00+08:00');
        // 单站 0.01 度 ≈ 1445m → 约 5.8 分钟到达，截止只有 2 分钟
        const plan = planRoute(
            [
                order({
                    orderId: '1', deliveryStatus: 'in_progress',
                    deadlineAt: now + 2 * 60_000,
                    pickup: pt(0, 0), dropoff: pt(0.01, 0, '3号楼'),
                }),
            ],
            { start: { lat: 0, lng: 0 }, now },
        );
        expect(plan.stops[0].lateMin).toBeGreaterThan(0);
    });
});

describe('planRouteWithDistances', () => {
    it('使用注入的真实路网矩阵计算总距离', async () => {
        const matrix = [
            [0, 1000, 5000],
            [1000, 0, 2000],
            [5000, 2000, 0],
        ];
        const plan = await planRouteWithDistances(
            [
                order({ orderId: 'A', deliveryStatus: 'in_progress', pickup: pt(0, 0), dropoff: pt(0.001, 0, 'A楼') }),
                order({ orderId: 'B', deliveryStatus: 'in_progress', pickup: pt(0, 0), dropoff: pt(0.002, 0, 'B楼') }),
            ],
            { start: { lat: 0, lng: 0 } },
            async () => matrix,
        );
        // 最优路径 起点→A（1000）→B（2000）
        expect(plan.totalDistanceM).toBe(3000);
        expect(plan.stops.map(s => s.name)).toEqual(['A楼', 'B楼']);
    });

    it('provider 抛错或维度不符时回退直线距离，不阻断出结果', async () => {
        const orders = [
            order({ orderId: '1', deliveryStatus: 'in_progress', pickup: pt(0, 0), dropoff: pt(0.01, 0, '3号楼') }),
        ];
        const thrown = await planRouteWithDistances(
            orders,
            { start: { lat: 0, lng: 0 } },
            async () => { throw new Error('network'); },
        );
        expect(thrown.stops).toHaveLength(1);
        expect(thrown.totalDistanceM).toBeGreaterThan(0);

        const mismatched = await planRouteWithDistances(
            orders,
            { start: { lat: 0, lng: 0 } },
            async () => [[0, 1]],
        );
        expect(mismatched.stops).toHaveLength(1);
        expect(mismatched.totalDistanceM).toBeGreaterThan(0);
    });
});
