/** 单个高峰时段：HH:mm，结束时间不含；start > end 视为跨零点 */
export interface RiderPeakWindow {
    start: string;
    end: string;
}
export interface RiderIncentiveConfig {
    enabled: boolean;
    peak: {
        windows: RiderPeakWindow[];
        bonusPerOrder: number;
    };
    reservation: {
        bonusPerOrder: number;
    };
    /** 按 minOrders 升序；达到当日第 N 单时发一次 */
    dailyTiers: Array<{
        minOrders: number;
        bonus: number;
    }>;
}
/** 单笔奖励上限（分）：防止脏配置把分成放大到离谱水平 */
export declare const RIDER_INCENTIVE_MAX_BONUS = 100000;
/** 'HH:mm' → 当日分钟数；非法返回 null */
export declare function clockMinutes(text: unknown): number | null;
/** 东八区当日分钟数（00:00 = 0） */
export declare function chinaMinutesOf(date: Date): number;
/** 东八区自然日区间 [start, end)：用于统计「当日已完成单数」 */
export declare function chinaDayRange(date: Date): {
    start: Date;
    end: Date;
};
/** 分钟是否落在窗口内（结束不含；start > end 视为跨零点） */
export declare function inPeakWindow(minutes: number, window: RiderPeakWindow): boolean;
/**
 * 严格校验并归一激励配置（后台写入用）。
 * null / 空对象 → null（等价关闭）；结构非法直接抛错，避免脏 JSON 静默失效。
 */
export declare function normalizeRiderIncentive(raw: unknown): RiderIncentiveConfig | null;
/** 运行时宽松解析：脏配置按「未配置」处理，不阻断送达 */
export declare function parseRiderIncentive(raw: unknown): RiderIncentiveConfig | null;
export interface RiderIncentiveInput {
    config: RiderIncentiveConfig | null;
    /** 本单送达时间（东八区判定高峰窗口） */
    deliveredAt: Date;
    /** 本单送达前，该骑手当日（东八区）已完成单数 */
    completedToday: number;
    /** 本单是否由预约接力单的预约骑手兑现 */
    isReservationFulfilled: boolean;
}
export interface RiderIncentiveResult {
    /** 本单应加发的激励（分） */
    bonus: number;
    /** 命中原因（运营可读，落 bonusNote 留痕） */
    note: string;
}
/**
 * 计算本单激励：返回加发金额与命中原因。
 * 冲单奖只在「本单使当日单量刚好跨过档位」时发放：completedToday < minOrders <= completedToday + 1。
 * 多档位理论上只可能命中一档（单量每次只 +1），取命中的最高档兜底。
 */
export declare function computeRiderIncentive(input: RiderIncentiveInput): RiderIncentiveResult;
