/** 骑手平均速度（m/s）：约 15km/h，用于校园短途 ETA 粗估 */
export declare const RIDER_SPEED_MPS = 4.2;
/** 直线距离 → 道路距离的经验系数（校园道路非直线，取 1.3 保守补偿） */
export declare const ROAD_DETOUR_FACTOR = 1.3;
/** 到达楼栋后的步行/上楼缓冲（分钟） */
export declare const DELIVERY_ENTRY_BUFFER_MIN = 2;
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
export declare function estimateTravelMinutes(distanceMeters: number, opts?: TravelEtaOptions): number;
/**
 * 剩余出餐时间（分钟）：平均出餐时长扣除接单至今已过时间，向上取整，最小 0。
 * 无接单时间（历史单/未开启商家确认）返回完整出餐时长，由调用方决定是否计入。
 */
export declare function prepRemainingMinutes(acceptedAt: Date | string | null | undefined, prepMinutes: number, now?: number): number;
