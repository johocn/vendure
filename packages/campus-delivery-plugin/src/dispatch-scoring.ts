import { haversineMeters } from './route-matrix';

/** 无人历史数据时的准点率中性值（不奖不罚） */
export const NEUTRAL_ON_TIME_RATE = 85;
/** 顺路判定上限：超过该距离按最差扣分，避免远距离骑手被误选 */
const DETOUR_MAX_M = 3000;

export interface ScoringRider {
    id: number;
    /** 信用分（0-100） */
    credit: number;
    /** 当前在途负载（单） */
    load: number;
    /** 近 30 天准时率（0-100），null=无样本 */
    onTimeRate?: number | null;
    /** 该单目的楼栋的历史完成单量（熟练度） */
    familiarOrders?: number;
    /** 驻点标签：与订单交接点一致时加分 */
    stationPoint?: string | null;
    /** 最近上报位置 */
    lat?: number | null;
    lng?: number | null;
}

export interface ScoringOrder {
    buildingId?: string | null;
    handoverPointName?: string | null;
    /** 取货点（接力单=交接点，R3=店铺坐标）；缺省不计算顺路度 */
    pickup?: { lat: number; lng: number } | null;
}

/**
 * 调度 2.0 加权评分（P2-1，纯函数）：信用分为基础，叠加准点率、楼栋熟练度、驻点匹配，
 * 再扣负载与取货距离。默认权重保持「信用分 100 vs 90 → 高信用优先」与「负载 +1 ≈ 12 分」
 * 的既有行为，避免上线首日派单口径突变。
 */
export function scoreRider(rider: ScoringRider, order: ScoringOrder): number {
    const credit = clamp(Number(rider.credit ?? 100), 0, 100);
    const load = Math.max(0, Number(rider.load ?? 0));
    const rate = rider.onTimeRate == null ? NEUTRAL_ON_TIME_RATE : clamp(Number(rider.onTimeRate), 0, 100);
    const familiar = clamp(Number(rider.familiarOrders ?? 0), 0, 20);
    const stationMatch = !!rider.stationPoint
        && !!order.handoverPointName
        && String(rider.stationPoint).trim() === String(order.handoverPointName).trim();
    let detourPenalty = 0;
    if (order.pickup && Number.isFinite(Number(rider.lat)) && Number.isFinite(Number(rider.lng))) {
        const meters = haversineMeters(
            { lat: Number(rider.lat), lng: Number(rider.lng) },
            order.pickup,
        );
        detourPenalty = clamp(meters / DETOUR_MAX_M, 0, 1) * 12;
    }
    return credit
        + (rate - NEUTRAL_ON_TIME_RATE) * 0.3
        + familiar * 0.5
        + (stationMatch ? 5 : 0)
        - load * 12
        - detourPenalty;
}

/** 从候选骑手中选最优：分数高者优先；同分再比负载低、信用高、id 小（结果确定可测） */
export function pickRiderForOrder<T extends ScoringRider>(
    riders: T[],
    order: ScoringOrder,
): T | null {
    let best: T | null = null;
    let bestScore = -Infinity;
    for (const r of riders) {
        const score = scoreRider(r, order);
        if (best == null) {
            best = r;
            bestScore = score;
            continue;
        }
        if (score > bestScore
            || (score === bestScore && compareTieBreak(r, best) < 0)) {
            best = r;
            bestScore = score;
        }
    }
    return best;
}

function compareTieBreak(a: ScoringRider, b: ScoringRider): number {
    const loadDiff = Number(a.load ?? 0) - Number(b.load ?? 0);
    if (loadDiff !== 0) return loadDiff;
    const creditDiff = Number(b.credit ?? 0) - Number(a.credit ?? 0);
    if (creditDiff !== 0) return creditDiff;
    return Number(a.id) - Number(b.id);
}

function clamp(n: number, min: number, max: number): number {
    if (!Number.isFinite(n)) return min;
    return Math.min(max, Math.max(min, n));
}
