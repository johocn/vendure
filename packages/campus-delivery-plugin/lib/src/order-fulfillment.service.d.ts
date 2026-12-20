import { ID, RequestContext, TransactionalConnection } from '@vendure/core';
import { RiderTaskService } from './rider-task.service';
/** 统一状态文案（C 端直接展示，避免前后端各维护一套映射） */
export declare const FULFILLMENT_STATUS_TEXT: Record<string, string>;
export interface FulfillmentStep {
    key: string;
    label: string;
    done: boolean;
    active: boolean;
    at: Date | null;
}
export interface FulfillmentEta {
    minutes: number;
    at: Date | null;
    overdueMinutes: number;
    /** rider=骑手实时估算 / promised=承诺时间 / delivered=已送达 / none=无可用数据 */
    source: string;
}
export interface OrderFulfillmentSnapshot {
    statusKey: string;
    statusText: string;
    timeline: FulfillmentStep[];
    promisedAt: Date | null;
    eta: FulfillmentEta;
    rider: any;
    deliveredAt: Date | null;
    flags: {
        canTrack: boolean;
        canUrge: boolean;
        isDelayed: boolean;
        isTerminal: boolean;
    };
    updatedAt: Date;
}
/**
 * 订单「状态投影」纯函数：把 Vendure order.state + campus customFields 折叠成单一 statusKey。
 * 优先级从强到弱：取消 → 待支付 → 已送达 → 异常 → 无骑手 → 各 hallStatus/配送态。
 */
export declare function deriveStatusKey(orderState: string, cf: any, route: string): string;
/**
 * 时间线投影：R1/R2 展示「两段接力」，其余路线展示「骑手一段到底」。
 * done 只表达事实（时间戳/状态），active 由 statusKey 决定当前节点。
 */
export declare function buildFulfillmentTimeline(args: {
    orderState: string;
    cf: any;
    route: string;
    statusKey: string;
    createdAt: Date;
}): FulfillmentStep[];
export declare class OrderFulfillmentService {
    private connection;
    private riderTaskService;
    constructor(connection: TransactionalConnection, riderTaskService: RiderTaskService);
    /** 订单状态快照：仅下单人本人可查。SSE 与 GraphQL 共用同一口径。 */
    snapshot(ctx: RequestContext, orderId: ID): Promise<OrderFulfillmentSnapshot>;
    /** 承诺送达时间：支付时固化的 promisedAt 优先，否则按下单时间 + 渠道配送时长兜底 */
    private resolvePromisedAt;
    private resolveDeliveryMinutes;
    /** 商家平均出餐时长（渠道配置，缺省 15 分钟） */
    private resolvePrepMinutes;
    /** 未取货且已记录商家接单时间时，把剩余出餐时间并入 ETA；跑腿单不计算出餐 */
    private prepWaitMinutes;
    /** ETA：配送中优先骑手实时估算（未取货叠加剩余出餐时间），否则用承诺时间推算剩余/超时 */
    private resolveEta;
}
