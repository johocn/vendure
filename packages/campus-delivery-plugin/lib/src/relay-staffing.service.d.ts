import { RequestContext, TransactionalConnection } from '@vendure/core';
/** 预测窗口：近 4 周同星期几同时段 */
export declare const STAFFING_WEEKS = 4;
/** 单人小时产能（单/小时）：校园短途接力按 3 单估算，可解释且偏保守 */
export declare const RIDERS_CAPACITY_PER_HOUR = 3;
export interface StaffingOrderLike {
    customFields: {
        handoverAt?: Date | string | null;
        handoverPointName?: string | null;
    };
}
export interface StaffingRow {
    handoverPoint: string;
    /** 校园小时 0-23 */
    hour: number;
    /** 该星期几该时段的历史日均单量 */
    avgOrders: number;
    suggestedRiders: number;
    taggedRiders: number;
    /** 缺口 = max(0, 建议 - 已打标) */
    gap: number;
}
export interface StaffingGap {
    handoverPoint: string;
    peakHour: number;
    suggestedRiders: number;
    taggedRiders: number;
    maxGap: number;
}
export interface StaffingPlan {
    targetDate: string;
    weekday: number;
    weeks: number;
    capacityPerRiderHour: number;
    rows: StaffingRow[];
    gaps: StaffingGap[];
    /** 全点位峰值缺口（0=运力充足） */
    totalGap: number;
}
/** 校园星期几（0=周日），UTC+8 固定偏移无夏令时 */
export declare function campusWeekday(t: number): number;
/** 目标日期解析：缺省=明天（提前 1 天给排班建议），非法日期回退明天 */
export declare function resolveTargetDay(input?: string | null, now?: number): number;
/**
 * 驻点排班预测（P2-4，纯函数）：
 * - 只统计目标星期几的历史交接单，按「交接点 × 小时」求日均单量；
 * - 建议人数 = ceil(日均单量 / 单人小时产能)；
 * - 与已打标驻点骑手数比较得到缺口，peak 行为该点位单量最高的小时。
 */
export declare function aggregateStaffing(args: {
    orders: StaffingOrderLike[];
    targetWeekday: number;
    weeks?: number;
    ridersByPoint: Map<string, number>;
    capacityPerRiderHour?: number;
}): Omit<StaffingPlan, 'targetDate' | 'weekday'>;
export declare class RelayStaffingService {
    private connection;
    constructor(connection: TransactionalConnection);
    /** 驻点排班建议：默认预报明天，可用 date=YYYY-MM-DD 指定 */
    plan(ctx: RequestContext, dateInput?: string | null): Promise<StaffingPlan>;
}
