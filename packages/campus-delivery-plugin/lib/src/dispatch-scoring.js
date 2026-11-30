"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.NEUTRAL_ON_TIME_RATE = void 0;
exports.scoreRider = scoreRider;
exports.pickRiderForOrder = pickRiderForOrder;
const route_matrix_1 = require("./route-matrix");
/** 无人历史数据时的准点率中性值（不奖不罚） */
exports.NEUTRAL_ON_TIME_RATE = 85;
/** 顺路判定上限：超过该距离按最差扣分，避免远距离骑手被误选 */
const DETOUR_MAX_M = 3000;
/**
 * 调度 2.0 加权评分（P2-1，纯函数）：信用分为基础，叠加准点率、楼栋熟练度、驻点匹配，
 * 再扣负载与取货距离。默认权重保持「信用分 100 vs 90 → 高信用优先」与「负载 +1 ≈ 12 分」
 * 的既有行为，避免上线首日派单口径突变。
 */
function scoreRider(rider, order) {
    var _a, _b, _c;
    const credit = clamp(Number((_a = rider.credit) !== null && _a !== void 0 ? _a : 100), 0, 100);
    const load = Math.max(0, Number((_b = rider.load) !== null && _b !== void 0 ? _b : 0));
    const rate = rider.onTimeRate == null ? exports.NEUTRAL_ON_TIME_RATE : clamp(Number(rider.onTimeRate), 0, 100);
    const familiar = clamp(Number((_c = rider.familiarOrders) !== null && _c !== void 0 ? _c : 0), 0, 20);
    const stationMatch = !!rider.stationPoint
        && !!order.handoverPointName
        && String(rider.stationPoint).trim() === String(order.handoverPointName).trim();
    let detourPenalty = 0;
    if (order.pickup && Number.isFinite(Number(rider.lat)) && Number.isFinite(Number(rider.lng))) {
        const meters = (0, route_matrix_1.haversineMeters)({ lat: Number(rider.lat), lng: Number(rider.lng) }, order.pickup);
        detourPenalty = clamp(meters / DETOUR_MAX_M, 0, 1) * 12;
    }
    return credit
        + (rate - exports.NEUTRAL_ON_TIME_RATE) * 0.3
        + familiar * 0.5
        + (stationMatch ? 5 : 0)
        - load * 12
        - detourPenalty;
}
/** 从候选骑手中选最优：分数高者优先；同分再比负载低、信用高、id 小（结果确定可测） */
function pickRiderForOrder(riders, order) {
    let best = null;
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
function compareTieBreak(a, b) {
    var _a, _b, _c, _d;
    const loadDiff = Number((_a = a.load) !== null && _a !== void 0 ? _a : 0) - Number((_b = b.load) !== null && _b !== void 0 ? _b : 0);
    if (loadDiff !== 0)
        return loadDiff;
    const creditDiff = Number((_c = b.credit) !== null && _c !== void 0 ? _c : 0) - Number((_d = a.credit) !== null && _d !== void 0 ? _d : 0);
    if (creditDiff !== 0)
        return creditDiff;
    return Number(a.id) - Number(b.id);
}
function clamp(n, min, max) {
    if (!Number.isFinite(n))
        return min;
    return Math.min(max, Math.max(min, n));
}
//# sourceMappingURL=dispatch-scoring.js.map