import { RequestContext, TransactionalConnection } from '@vendure/core';
import { StatsRange } from './delivery-stats.service';
/** 迟到归因（P2-2）：与订单 leg1LateReason 落库值一致；none=准点或未归因 */
export type RelayLateKey = 'leg1_late' | 'handover_wait' | 'leg2_late' | 'none';
export interface RelayOrderLike {
    id: unknown;
    code: string;
    state?: string;
    createdAt: Date | string;
    channels?: Array<{
        id: unknown;
        code: string;
    }> | null;
    customFields: {
        fulfillmentRoute?: string | null;
        handoverAt?: Date | string | null;
        leg1DueAt?: Date | string | null;
        leg2DueAt?: Date | string | null;
        pickedUpAt?: Date | string | null;
        deliveredAt?: Date | string | null;
        handoverWaitSec?: number | null;
        relayReservedAt?: Date | string | null;
        relayAcceptedAt?: Date | string | null;
        leg1LateReason?: string | null;
        exceptionType?: string | null;
        riderEarning?: number | null;
        handoverPointName?: string | null;
    };
}
export interface RelayStatsKpi {
    relayOrders: number;
    /** 第一段到交接点准时率（handoverAt ≤ leg1DueAt） */
    leg1OnTimeRate: number;
    /** 交接等待（货到→第二段取货）中位数/95 分位，单位分钟 */
    handoverWaitP50: number;
    handoverWaitP95: number;
    /** 第二段送达准时率（deliveredAt ≤ leg2DueAt + 渠道宽限） */
    leg2OnTimeRate: number;
    /** 预约覆盖率：有 relayReservedAt 的接力单占比 */
    reserveCoverage: number;
    /** 预约兑现率：预约骑手实际接手（relayAcceptedAt）占比 */
    reserveFulfillRate: number;
    /** 交接异常率：handover_lost/handover_wrong 占比 */
    lostRate: number;
    /** 单均接力成本（分）：第二段骑手分成均值 */
    avgRelayCostFen: number;
}
export interface RelayLateBreakdown {
    leg1Late: number;
    handoverWait: number;
    leg2Late: number;
    none: number;
}
export interface RelayPointLine {
    handoverPoint: string;
    orders: number;
    leg1OnTimeRate: number;
    handoverWaitP50: number;
    handoverWaitP95: number;
    leg2OnTimeRate: number;
    lostRate: number;
}
export interface RelayHourLine {
    /** 校园小时 0-23（窗口内聚合，用于时段下钻） */
    hour: number;
    orders: number;
    handoverWaitP50: number;
}
export interface RelayStatsPayload {
    range: StatsRange;
    windowStart: Date;
    kpis: RelayStatsKpi;
    lateBreakdown: RelayLateBreakdown;
    byPoint: RelayPointLine[];
    byHour: RelayHourLine[];
}
/** 最近秩百分位（P50/P95）：样本为空返回 0，单位毫秒 */
export declare function percentile(values: number[], p: number): number;
/** 交接等待秒数：优先用落库值（取货时写入），历史单回退 pickedUpAt - handoverAt */
export declare function handoverWaitSecOf(cf: RelayOrderLike['customFields']): number | null;
/** 交接类异常（P1-6 新增类型） */
export declare function isHandoverLost(cf: RelayOrderLike['customFields']): boolean;
/**
 * R1 接力专项看板聚合（P2-3，纯函数便于单测）。
 * 口径：
 * - 接力单 = 窗口内未取消且 fulfillmentRoute ∈ R1/R2；
 * - 第一段准时 = handoverAt ≤ leg1DueAt（无截止的历史单不计分）；
 * - 交接等待 = handoverWaitSec（缺失用 pickedUpAt-handoverAt）；
 * - 第二段准时 = deliveredAt ≤ leg2DueAt + 渠道宽限；
 * - 预约覆盖 = relayReservedAt 非空 / 已到交接点（handoverAt 非空）单；兑现 = relayAcceptedAt 非空 / 已预约；
 * - 丢餐率 = exceptionType ∈ handover_lost/handover_wrong / 接力单；
 * - 单均成本 = riderEarning 均值（第二段分成，单位分）。
 */
export declare function aggregateRelayStats(args: {
    orders: RelayOrderLike[];
    graceByChannel: Map<number, number>;
    windowStart: number;
    now: number;
    range: StatsRange;
}): RelayStatsPayload;
export declare class RelayStatsService {
    private connection;
    constructor(connection: TransactionalConnection);
    stats(ctx: RequestContext, rangeInput?: string | null): Promise<RelayStatsPayload>;
}
