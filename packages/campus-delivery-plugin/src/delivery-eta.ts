/** 骑手平均速度（m/s）：约 15km/h，用于校园短途 ETA 粗估 */
export const RIDER_SPEED_MPS = 4.2;
/** 直线距离 → 道路距离的经验系数（校园道路非直线，取 1.3 保守补偿） */
export const ROAD_DETOUR_FACTOR = 1.3;
/** 到达楼栋后的步行/上楼缓冲（分钟） */
export const DELIVERY_ENTRY_BUFFER_MIN = 2;

export interface TravelEtaOptions {
    speedMps?: number;
    /** 直线距离的道路绕行系数 */
    detourFactor?: number;
    /** 楼栋内步行/上楼缓冲；接力到交接点场景应为 0 */
    entryBufferMin?: number;
}

/**
 * 骑手路程时间估算（分钟）：道路距离 = 直线距离 × 绕行系数，再按速度折算并加楼栋缓冲。
 * 距离不可用或 <30m 视为已到楼下，返回 0。
 */
export function estimateTravelMinutes(distanceMeters: number, opts: TravelEtaOptions = {}): number {
    const d = Number(distanceMeters);
    if (!Number.isFinite(d) || d <= 0) return 0;
    if (d < 30) return 0;
    const speed = opts.speedMps ?? RIDER_SPEED_MPS;
    const factor = opts.detourFactor ?? ROAD_DETOUR_FACTOR;
    const buffer = opts.entryBufferMin ?? DELIVERY_ENTRY_BUFFER_MIN;
    if (!Number.isFinite(speed) || speed <= 0) return 0;
    return Math.max(1, Math.ceil((d * Math.max(1, factor)) / speed / 60) + Math.max(0, buffer));
}
