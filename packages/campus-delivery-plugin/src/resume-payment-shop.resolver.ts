import { Args, Mutation, Resolver } from '@nestjs/graphql';
import {
    Allow,
    Ctx,
    isGraphQlErrorResult,
    Order,
    OrderService,
    Permission,
    RequestContext,
    SessionService,
    Transaction,
    UserInputError,
} from '@vendure/core';

/**
 * 待付款订单续付（C 端）。
 *
 * Vendure 3 的 Shop API 不暴露「切换活跃订单」能力，而 addPaymentToOrder 只作用于 session.activeOrder，
 * 导致用户「下单后未支付成功」再无入口补付。这里补一个最小 mutation：
 * 校验订单归属 + 状态可支付后，把目标订单设为当前 session 的 activeOrder，
 * 前端随后照常调用 eligiblePaymentMethods / addPaymentToOrder 完成续付。
 */
@Resolver()
export class ResumePaymentShopResolver {
    constructor(
        private sessionService: SessionService,
        private orderService: OrderService,
    ) {}

    @Mutation()
    @Allow(Permission.Owner)
    async campusResumePaymentOrder(
        @Ctx() ctx: RequestContext,
        @Args('orderId') orderId: string,
    ): Promise<Order> {
        const order = await this.orderService.findOne(ctx, orderId);
        // 归属校验：订单必须属于当前登录客户，避免越权把他人的待付款单据设为活跃订单
        if (!order || !order.customer || !ctx.activeUserId || order.customer.user?.id !== ctx.activeUserId) {
            throw new UserInputError('ORDER_NOT_FOUND');
        }
        if (order.state !== 'ArrangingPayment') {
            throw new UserInputError('ORDER_NOT_PAYABLE');
        }
        if (!ctx.session) {
            throw new UserInputError('SESSION_REQUIRED');
        }
        await this.sessionService.setActiveOrder(ctx, ctx.session, order);
        return order;
    }

    /**
     * 切换已授权订单（PaymentAuthorized）的支付方式（C 端）。
     *
     * 典型场景：微信 JSAPI 收银台取消后订单停在 PaymentAuthorized，用户改选货到付款。
     * Vendure 默认状态机没有 PaymentAuthorized → ArrangingPayment 回退边，
     * 直接 addPaymentToOrder 会被 canAddPaymentToOrder 拒绝。这里走合法路径：
     * 取消原 Authorized payment → PaymentAuthorized → Modifying → 用新方式 addPaymentToOrder
     * （默认支付流程在 Modifying 下可自动流转回 PaymentAuthorized/PaymentSettled）。
     * 整个切换包在事务里，任一步失败回滚，原支付方式保持不变。
     */
    @Mutation()
    @Allow(Permission.Owner)
    @Transaction()
    async campusSwitchOrderPaymentMethod(
        @Ctx() ctx: RequestContext,
        @Args('orderId') orderId: string,
        @Args('method') method: string,
        @Args('metadata', { nullable: true }) metadata?: string,
    ): Promise<Order> {
        const order = await this.orderService.findOne(ctx, orderId, [
            'customer',
            'customer.user',
            'payments',
            'fulfillments',
        ]);
        // 归属校验：只能切换自己的订单
        if (!order || !order.customer || !ctx.activeUserId || order.customer.user?.id !== ctx.activeUserId) {
            throw new UserInputError('ORDER_NOT_FOUND');
        }
        if (order.state !== 'PaymentAuthorized') {
            throw new UserInputError('ORDER_NOT_SWITCHABLE');
        }
        // 已发货/已有履约的订单不允许改支付方式
        if ((order.fulfillments?.length ?? 0) > 0) {
            throw new UserInputError('ORDER_ALREADY_FULFILLED');
        }
        const payments = order.payments ?? [];
        // 已有已结算支付（真实已收款）不允许改支付方式
        if (payments.some(p => p.state === 'Settled')) {
            throw new UserInputError('ORDER_ALREADY_PAID');
        }
        const authorized = payments.filter(p => p.state === 'Authorized');
        if (authorized.length === 0) {
            throw new UserInputError('NO_AUTHORIZED_PAYMENT');
        }
        const eligible = await this.orderService.getEligiblePaymentMethods(ctx, order.id);
        if (!eligible.some(m => String(m.code) === String(method))) {
            throw new UserInputError('PAYMENT_METHOD_NOT_ELIGIBLE');
        }
        let parsedMetadata: Record<string, any> = {};
        if (metadata) {
            try {
                const parsed = JSON.parse(metadata);
                if (parsed && typeof parsed === 'object') parsedMetadata = parsed;
            } catch {
                throw new UserInputError('INVALID_PAYMENT_METADATA');
            }
        }
        // 1. 取消原 Authorized 支付（如微信 JSAPI 预支付授权）
        for (const payment of authorized) {
            const cancelled = await this.orderService.cancelPayment(ctx, payment.id);
            if (isGraphQlErrorResult(cancelled)) {
                throw new UserInputError(cancelled.message || 'CANCEL_PAYMENT_FAILED');
            }
        }
        // 2. PaymentAuthorized → Modifying（合法回退边，允许重新加支付）
        const modified = await this.orderService.transitionToState(ctx, order.id, 'Modifying');
        if (isGraphQlErrorResult(modified)) {
            throw new UserInputError(modified.message || 'ORDER_SWITCH_FAILED');
        }
        // 3. 用新支付方式重新加支付（COD handler 直接返回 Authorized，订单自动回到 PaymentAuthorized）
        const switched = await this.orderService.addPaymentToOrder(ctx, order.id, {
            method,
            metadata: parsedMetadata,
        });
        if (isGraphQlErrorResult(switched)) {
            throw new UserInputError(switched.message || 'PAYMENT_SWITCH_FAILED');
        }
        return switched;
    }
}
