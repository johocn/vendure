import { ID, Order, RequestContext, TransactionalConnection } from '@vendure/core';
import { CampusFulfillmentConfig } from './campus-fulfillment-config.entity';
import { CapacityService } from './capacity.service';
import { FeishuNotifyService } from './feishu/feishu-notify.service';
import { HallGrabService } from './hall-grab.service';
import { SupportService } from './support.service';
import { RiderService } from './rider.service';
/** 接力预约放量窗口：第一段 ETA 进入该窗口才允许第二段骑手预约（plan 4.1-2） */
export declare const RELAY_RESERVE_WINDOW_MIN = 15;
/** 预约有效期：超时未到货自动释放，回到公共大厅，避免长期独占运力 */
export declare const RELAY_RESERVE_TTL_MIN = 15;
/** 第二段预算（分钟）：第一段截止 = 承诺送达 - 该预算，用于分段迟到归因 */
export declare const LEG2_BUDGET_MIN = 15;
/** 交接点滞留升级档位（分钟）：提醒 → 改派 → 建工单（plan P0-4） */
export declare const HANDOVER_STALE_TIERS_MIN: readonly [10, 20, 30];
/** 第一段「未到交接点」的状态集合（可被预约） */
export declare const PRE_HANDOVER_STATUSES: string[];
/** 交接点坐标点 */
export interface RelayPoint {
    lat: number;
    lng: number;
}
/** ETA 纯函数入参：便于单测（不依赖数据库/地图接口） */
export interface Leg1EtaInput {
    now: Date;
    /** 第一段剩余备餐/出餐时间（分钟），已由 prepRemainingMinutes 折算 */
    prepMin: number;
    /** 商家→交接点骑行时间（分钟）；null=无坐标，走兜底 */
    travelMin: number | null;
    /** 预约时段开始时间（预约单）：命中时 ETA 取时段开始，不参与实时推算 */
    scheduledFor?: Date | null;
}
/**
 * 第一段 ETA（纯函数）：now + 备餐 + 骑行时间。
 * - 预约单未到放量窗口：ETA 取 scheduledFor（不在预约窗口内会被看板过滤）；
 * - 无坐标/地图不可用：按 8 分钟兜底，source='fallback' 供报表区分口径。
 */
export declare function estimateLeg1Eta(input: Leg1EtaInput): {
    at: Date;
    source: 'distance' | 'slot' | 'fallback';
};
/**
 * 第一段迟到归因（纯函数）：到交接点时间晚于 leg1DueAt → 'leg1_late'，否则空串。
 * 无截止时间（历史单/未固化的在途单）不做归因，避免误判。
 */
export declare function leg1LateReason(cf: any, arrivedAt: Date): 'leg1_late' | '';
/**
 * 分段迟到归因（P2-2，先只记录不自动赔付）：取货时已写 leg1_late/handover_wait 的保留原判，
 * 否则送达晚于 leg2DueAt 记为 leg2_late。仅 R1/R2 接力单参与；非接力/无截止返回空串。
 */
export declare function lateAttribution(cf: any, deliveredAt: Date): 'leg1_late' | 'handover_wait' | 'leg2_late' | '';
/** 第一段剩余备餐时间（分钟）：按当前履约状态折算，粗粒度但可解释 */
export declare function prepRemainingMinutes(cf: any, cfg?: CampusFulfillmentConfig | null): number;
/**
 * R1/R2 接力预约（P0-1/2/3）。
 *
 * 设计要点：
 * - 预约不改变 hallStatus（订单仍停在前段状态），只写 relayReservedRiderId/expireAt，对该骑手独占；
 * - 货到交接点（enterHallForHandover）时若预约有效且骑手在线 → CAS 直接指派，货到即走；
 * - 过期自动释放（每轮调度扫描），预约迟迟不来则回到公共大厅，不影响兜底链路；
 * - 所有写入都用条件 UPDATE（hallStatus 集合 + state<>'Cancelled'），与取消并发不复活订单。
 */
export declare class RelayReservationService {
    private connection;
    private grab;
    private capacity;
    private riderService;
    private feishu?;
    private support?;
    constructor(connection: TransactionalConnection, grab: HallGrabService, capacity: CapacityService, riderService: RiderService, feishu?: FeishuNotifyService | undefined, support?: SupportService | undefined);
    /** 预约看板：当前渠道内 ETA 进入窗口、尚无有效预约的 R1/R2 单 + 本人已预约单 */
    board(ctx: RequestContext): Promise<any[]>;
    /** 预约（骑手侧）：校验窗口 + 独占写；已预约他人且未过期直接拒绝 */
    reserve(ctx: RequestContext, orderId: ID): Promise<{
        ok: boolean;
        expireAt: Date;
    }>;
    /** 释放预约（骑手主动放弃 / 过期释放 / 货到时骑手不在线）：只清预约字段，不动 hallStatus */
    release(ctx: RequestContext | null, orderId: ID, reason?: string): Promise<boolean>;
    /** 预约骑手主动放弃（校验归属） */
    releaseByRider(ctx: RequestContext, orderId: ID): Promise<{
        ok: boolean;
    }>;
    /**
     * 货到即派（P0-3）：enterHallForHandover 成功后调用。
     * 预约有效 + 骑手仍在线 → CAS 指派（复用 HallGrabService，交接码/通知/信用规则一致）；
     * 预约失效/骑手离线 → 清预约并落回公共大厅，由大厅/强派兜底。
     */
    assignReservedOnArrival(ctx: RequestContext, orderId: number): Promise<boolean>;
    /** 过期预约自动释放（调度每轮调用；跨渠道，幂等） */
    expireReservations(): Promise<number>;
    /**
     * 交接点滞留升级（P0-4）：货到 10/20/30 分钟无人取。
     * 10min：群告警 + 重推预约骑手；20min：仍未取则强派在线骑手；30min：建异常工单交人工。
     */
    sweepHandoverStale(ctx: RequestContext, cfg: CampusFulfillmentConfig | null): Promise<number>;
    /** 计算并落库第一段 ETA（看板/预约/推送共用）；已到交接点返回 null */
    computeLeg1Eta(ctx: RequestContext, order: Order, cfg: CampusFulfillmentConfig | null, now?: Date): Promise<{
        at: Date;
        source: 'distance' | 'slot' | 'fallback';
    } | null>;
    /** 商家→交接点骑行时间（分钟）：腾讯路网优先，失败回退直线 × 路网系数；无坐标返回 null */
    private travelMinutes;
    private point;
    private toBoardRow;
    private staleLevel;
    /** 改派对象：在线、信用达标、当前无在途单的骑手优先 */
    private pickRelayRider;
    private isRiderOnline;
    /** 清预约（不动 hallStatus）：仅清未接手（relayAcceptedAt 为空）的预约 */
    private clearReservation;
    /** 条件写（CAS）：只允许 hallStatus 在 from 集合内且未取消的订单更新 */
    private casWrite;
}
