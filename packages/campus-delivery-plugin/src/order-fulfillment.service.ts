import { Injectable } from '@nestjs/common';
import { ForbiddenError, ID, Order, RequestContext, TransactionalConnection, UserInputError } from '@vendure/core';
import { CampusFulfillmentConfig } from './campus-fulfillment-config.entity';
import { prepRemainingMinutes } from './delivery-eta';
import { RiderTaskService } from './rider-task.service';

/** 渠道未配置配送时长时的兜底承诺时长（分钟） */
const DEFAULT_DELIVERY_MINUTES = 40;
const DEFAULT_PREP_MINUTES = 15;

/** 尚未完成支付的订单状态：其余状态一律视为已支付（含 Cancelled 单独处理） */
const UNPAID_STATES = new Set(['Created', 'AddingItems', 'ArrangingPayment']);

/** 终态（前端停流/停轮询） */
const TERMINAL_KEYS = new Set(['delivered', 'cancelled', 'no_rider', 'exception_done']);

/** 统一状态文案（C 端直接展示，避免前后端各维护一套映射） */
export const FULFILLMENT_STATUS_TEXT: Record<string, string> = {
    cancelled: '订单已取消',
    pending_payment: '待支付',
    paid: '已支付，等待商家接单',
    pending_merchant: '等待商家接单',
    merchant_accepted: '商家已接单',
    scheduled: '预约单，等待配送',
    third_party_pending: '等待外部配送接单',
    leg1_delivering: '第一段配送中',
    handover: '已到校园交接点，等待接力骑手',
    pending_rider: '正在匹配骑手',
    rider_assigned: '骑手已接单，正在赶往取货',
    picked_up: '骑手已取货',
    delivering: '配送中',
    delivered: '已送达',
    exception: '配送异常，平台处理中',
    exception_done: '异常已处理',
    no_rider: '暂无骑手，平台处理中',
};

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
export function deriveStatusKey(orderState: string, cf: any, route: string): string {
    if (orderState === 'Cancelled') return 'cancelled';
    if (UNPAID_STATES.has(orderState)) return 'pending_payment';

    const ds = String(cf?.deliveryStatus ?? '');
    const hs = String(cf?.hallStatus ?? '');
    const tp = String(cf?.thirdPartyState ?? '');
    const relay = route === 'R1' || route === 'R2';
    // R1/R2 外部快递 delivered 只代表第一段到交接点，仍需第二段接力
    const delivered =
        ds === 'delivered' ||
        !!cf?.deliveredAt ||
        orderState === 'Delivered' ||
        hs === 'delivered' ||
        (tp === 'delivered' && !relay);
    if (delivered) return 'delivered';

    if (ds === 'exception') return hs === 'exception_final' ? 'exception_done' : 'exception';
    if (hs === 'no_rider_final' || hs === 'no_rider_manual') return 'no_rider';
    if (hs === 'scheduled') return 'scheduled';
    if (hs === 'pending_merchant') return 'pending_merchant';
    if (hs === 'accepted') return 'merchant_accepted';
    if (hs === 'merchant_delivering') return 'leg1_delivering';

    if (hs === 'third_party') {
        if (tp === 'accepted' || tp === 'pickup') return 'leg1_delivering';
        if (tp === 'delivered') return 'handover';
        return 'third_party_pending';
    }

    if (ds === 'in_progress') return 'delivering';
    if (ds === 'assigned' || hs === 'owned_dispatched') return 'rider_assigned';

    if (hs === 'open' || hs === 'owned_pool' || hs === 'pending_dispatch') {
        return cf?.handoverAt && relay ? 'handover' : 'pending_rider';
    }
    if (hs === 'grabbed') {
        return cf?.handoverAt && !ds ? 'handover' : 'rider_assigned';
    }
    if (cf?.handoverAt && relay) return 'handover';
    return 'paid';
}

/** 当前 statusKey 对应的「正在发生」节点；返回 null 表示由「首个未完成节点」兜底 */
function activeStepKey(statusKey: string): string | null {
    switch (statusKey) {
        case 'pending_payment': return 'paid';
        case 'paid':
        case 'pending_merchant':
        case 'merchant_accepted':
        case 'third_party_pending': return 'merchant_accept';
        case 'scheduled': return 'paid';
        case 'leg1_delivering': return 'leg1_arrive';
        case 'handover': return 'handover';
        case 'pending_rider': return 'rider_assign';
        case 'rider_assigned': return 'rider_assign';
        case 'picked_up': return 'rider_pickup';
        case 'delivering': return 'delivering';
        default: return null;
    }
}

/**
 * 时间线投影：R1/R2 展示「两段接力」，其余路线展示「骑手一段到底」。
 * done 只表达事实（时间戳/状态），active 由 statusKey 决定当前节点。
 */
export function buildFulfillmentTimeline(args: {
    orderState: string;
    cf: any;
    route: string;
    statusKey: string;
    createdAt: Date;
}): FulfillmentStep[] {
    const { orderState, cf, route, statusKey, createdAt } = args;
    const ds = String(cf?.deliveryStatus ?? '');
    const hs = String(cf?.hallStatus ?? '');
    const tp = String(cf?.thirdPartyState ?? '');
    const relay = route === 'R1' || route === 'R2';
    const delivered = statusKey === 'delivered';
    const paid = !UNPAID_STATES.has(orderState) && orderState !== 'Cancelled';

    const pickedUp = !!cf?.pickedUpAt || ds === 'in_progress' || delivered;
    const assigned = !!cf?.assignedAt || ds === 'assigned' || pickedUp || hs === 'owned_dispatched';
    const merchantDone =
        ['accepted', 'open', 'grabbed', 'owned_pool', 'owned_dispatched', 'merchant_delivering', 'third_party'].includes(hs) ||
        assigned ||
        delivered ||
        ['merchant_accepted', 'third_party_pending', 'leg1_delivering', 'handover', 'pending_rider', 'rider_assigned', 'picked_up', 'delivering', 'exception'].includes(statusKey);
    const handed =
        !!cf?.handoverAt ||
        ['open', 'grabbed', 'delivered'].includes(hs) ||
        tp === 'delivered';

    const nodes: Array<{ key: string; label: string; done: boolean; at: Date | null }> = [
        { key: 'placed', label: '下单成功', done: true, at: createdAt },
        { key: 'paid', label: '支付成功', done: paid, at: null },
        { key: 'merchant_accept', label: '商家接单', done: merchantDone, at: cf?.autoAcceptedAt ? new Date(cf.autoAcceptedAt) : null },
    ];
    if (relay) {
        nodes.push(
            { key: 'leg1_arrive', label: '第一段送达交接点', done: handed, at: cf?.handoverAt ? new Date(cf.handoverAt) : null },
            { key: 'handover', label: '接力骑手取货', done: pickedUp, at: cf?.pickedUpAt ? new Date(cf.pickedUpAt) : null },
            { key: 'delivering', label: '配送上楼', done: delivered, at: null },
        );
    } else {
        nodes.push(
            { key: 'rider_assign', label: '骑手接单', done: assigned, at: cf?.assignedAt ? new Date(cf.assignedAt) : null },
            { key: 'rider_pickup', label: '骑手取货', done: pickedUp, at: cf?.pickedUpAt ? new Date(cf.pickedUpAt) : null },
            { key: 'delivering', label: '配送中', done: delivered, at: null },
        );
    }
    nodes.push({ key: 'delivered', label: '已送达', done: delivered, at: cf?.deliveredAt ? new Date(cf.deliveredAt) : null });

    const activeKey = activeStepKey(statusKey);
    let fallbackApplied = false;
    return nodes.map(n => {
        let active = activeKey === n.key && !n.done;
        if (!active && statusKey !== 'cancelled' && !TERMINAL_KEYS.has(statusKey) && !n.done && !fallbackApplied) {
            active = true;
            fallbackApplied = true;
        }
        return { ...n, active };
    });
}

@Injectable()
export class OrderFulfillmentService {
    constructor(
        private connection: TransactionalConnection,
        private riderTaskService: RiderTaskService,
    ) {}

    /** 订单状态快照：仅下单人本人可查。SSE 与 GraphQL 共用同一口径。 */
    async snapshot(ctx: RequestContext, orderId: ID): Promise<OrderFulfillmentSnapshot> {
        if (!ctx.activeUserId) throw new ForbiddenError();
        const order = await this.connection.getRepository(ctx, Order).findOne({
            where: { id: orderId as any },
            relations: ['customer'],
        });
        if (!order) throw new UserInputError('ORDER_NOT_FOUND');
        if (order.customer?.user?.id !== ctx.activeUserId) throw new ForbiddenError();

        const cf = (order.customFields ?? {}) as any;
        const route = String(cf.fulfillmentRoute ?? (cf.orderKind === 'errand' ? 'R5' : ''));
        const statusKey = deriveStatusKey(order.state, cf, route);

        let rider: any = null;
        try {
            rider = await this.riderTaskService.orderRider(ctx, orderId);
        } catch {
            // 骑手信息失败不影响状态投影（跟踪页降级为无地图）
            rider = null;
        }

        const promisedAt = await this.resolvePromisedAt(ctx, order, cf);
        const deliveredAt = cf.deliveredAt ? new Date(cf.deliveredAt) : null;
        const prepMinutes = await this.resolvePrepMinutes(ctx);
        const eta = this.resolveEta(statusKey, rider, promisedAt, deliveredAt, cf, prepMinutes);
        // 骑手卡 ETA 与统一投影对齐（未取货时含剩余出餐时间）
        if (rider && eta.source === 'rider') rider = { ...rider, etaMinutes: eta.minutes };
        const terminal = TERMINAL_KEYS.has(statusKey);

        return {
            statusKey,
            statusText: FULFILLMENT_STATUS_TEXT[statusKey] ?? '配送中',
            timeline: buildFulfillmentTimeline({
                orderState: order.state,
                cf,
                route,
                statusKey,
                createdAt: new Date(order.createdAt),
            }),
            promisedAt,
            eta,
            rider,
            deliveredAt,
            flags: {
                canTrack: !terminal && ['rider_assigned', 'picked_up', 'delivering'].includes(statusKey),
                canUrge: !terminal && ['rider_assigned', 'picked_up', 'delivering', 'handover'].includes(statusKey),
                isDelayed: eta.overdueMinutes > 0 && !terminal,
                isTerminal: terminal,
            },
            updatedAt: new Date(),
        };
    }

    /** 承诺送达时间：支付时固化的 promisedAt 优先，否则按下单时间 + 渠道配送时长兜底 */
    private async resolvePromisedAt(ctx: RequestContext, order: Order, cf: any): Promise<Date | null> {
        if (cf.promisedAt) return new Date(cf.promisedAt);
        const minutes = await this.resolveDeliveryMinutes(ctx);
        return new Date(new Date(order.createdAt).getTime() + minutes * 60_000);
    }

    private async resolveDeliveryMinutes(ctx: RequestContext): Promise<number> {
        try {
            const cfg = await this.connection
                .getRepository(ctx, CampusFulfillmentConfig)
                .findOne({ where: { channelId: ctx.channelId as any } });
            const fromCfg = Number(cfg?.deliveryMinutes ?? NaN);
            if (Number.isFinite(fromCfg) && fromCfg > 0) return fromCfg;
        } catch {
            // 配置读取失败按渠道自定义字段/默认值兜底
        }
        const fromChannel = Number((ctx.channel?.customFields as any)?.deliveryMinutes ?? NaN);
        return Number.isFinite(fromChannel) && fromChannel > 0 ? fromChannel : DEFAULT_DELIVERY_MINUTES;
    }

    /** 商家平均出餐时长（渠道配置，缺省 15 分钟） */
    private async resolvePrepMinutes(ctx: RequestContext): Promise<number> {
        try {
            const cfg = await this.connection
                .getRepository(ctx, CampusFulfillmentConfig)
                .findOne({ where: { channelId: ctx.channelId as any } });
            const v = Number(cfg?.prepMinutes ?? NaN);
            if (Number.isFinite(v) && v > 0) return v;
        } catch {
            // 配置读取失败用默认值
        }
        return DEFAULT_PREP_MINUTES;
    }

    /** 未取货且已记录商家接单时间时，把剩余出餐时间并入 ETA；跑腿单不计算出餐 */
    private prepWaitMinutes(statusKey: string, cf: any, prepMinutes: number): number {
        if (statusKey !== 'rider_assigned') return 0;
        if (cf?.orderKind === 'errand' || cf?.fulfillmentRoute === 'R5') return 0;
        if (!cf?.acceptedAt) return 0;
        return prepRemainingMinutes(cf.acceptedAt, prepMinutes);
    }

    /** ETA：配送中优先骑手实时估算（未取货叠加剩余出餐时间），否则用承诺时间推算剩余/超时 */
    private resolveEta(
        statusKey: string,
        rider: any,
        promisedAt: Date | null,
        deliveredAt: Date | null,
        cf: any,
        prepMinutes: number,
    ): FulfillmentEta {
        const now = Date.now();
        const overdueMinutes = promisedAt ? Math.max(0, Math.ceil((now - promisedAt.getTime()) / 60_000)) : 0;

        if (['delivered', 'cancelled', 'no_rider', 'exception_done'].includes(statusKey)) {
            return { minutes: 0, at: deliveredAt, overdueMinutes, source: 'delivered' };
        }
        const riderMinutes = Number(rider?.etaMinutes);
        if (
            rider &&
            Number.isFinite(riderMinutes) &&
            ['rider_assigned', 'picked_up', 'delivering'].includes(statusKey)
        ) {
            const prep = this.prepWaitMinutes(statusKey, cf, prepMinutes);
            const minutes = Math.max(0, riderMinutes) + prep;
            return {
                minutes,
                at: new Date(now + minutes * 60_000),
                overdueMinutes,
                source: 'rider',
            };
        }
        if (!promisedAt) return { minutes: 0, at: null, overdueMinutes: 0, source: 'none' };
        const remaining = Math.max(0, Math.ceil((promisedAt.getTime() - now) / 60_000));
        return { minutes: remaining, at: promisedAt, overdueMinutes, source: 'promised' };
    }
}
