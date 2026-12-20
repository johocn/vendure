"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DELIVERY_ENTRY_BUFFER_MIN = exports.ROAD_DETOUR_FACTOR = exports.RIDER_SPEED_MPS = void 0;
exports.estimateTravelMinutes = estimateTravelMinutes;
exports.prepRemainingMinutes = prepRemainingMinutes;
/** 骑手平均速度（m/s）：约 15km/h，用于校园短途 ETA 粗估 */
exports.RIDER_SPEED_MPS = 4.2;
/** 直线距离 → 道路距离的经验系数（校园道路非直线，取 1.3 保守补偿） */
exports.ROAD_DETOUR_FACTOR = 1.3;
/** 到达楼栋后的步行/上楼缓冲（分钟） */
exports.DELIVERY_ENTRY_BUFFER_MIN = 2;
/**
 * 骑手路程时间估算（分钟）：道路距离 = 直线距离 × 绕行系数，再按速度折算并加楼栋缓冲。
 * 距离不可用或 <30m 视为已到楼下，返回 0。
 */
function estimateTravelMinutes(distanceMeters, opts = {}) {
    var _a, _b, _c;
    const d = Number(distanceMeters);
    if (!Number.isFinite(d) || d <= 0)
        return 0;
    if (d < 30)
        return 0;
    const speed = (_a = opts.speedMps) !== null && _a !== void 0 ? _a : exports.RIDER_SPEED_MPS;
    const factor = (_b = opts.detourFactor) !== null && _b !== void 0 ? _b : exports.ROAD_DETOUR_FACTOR;
    const buffer = (_c = opts.entryBufferMin) !== null && _c !== void 0 ? _c : exports.DELIVERY_ENTRY_BUFFER_MIN;
    if (!Number.isFinite(speed) || speed <= 0)
        return 0;
    return Math.max(1, Math.ceil((d * Math.max(1, factor)) / speed / 60) + Math.max(0, buffer));
}
/**
 * 剩余出餐时间（分钟）：平均出餐时长扣除接单至今已过时间，向上取整，最小 0。
 * 无接单时间（历史单/未开启商家确认）返回完整出餐时长，由调用方决定是否计入。
 */
function prepRemainingMinutes(acceptedAt, prepMinutes, now = Date.now()) {
    const prep = Number(prepMinutes);
    if (!Number.isFinite(prep) || prep <= 0)
        return 0;
    const at = acceptedAt ? new Date(acceptedAt).getTime() : NaN;
    if (!Number.isFinite(at))
        return Math.ceil(prep);
    const elapsedMin = Math.max(0, (now - at) / 60000);
    return Math.max(0, Math.ceil(prep - elapsedMin));
}
//# sourceMappingURL=delivery-eta.js.map