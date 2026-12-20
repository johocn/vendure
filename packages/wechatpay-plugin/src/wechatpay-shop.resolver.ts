import { Args, Mutation, Resolver } from '@nestjs/graphql';
import {
    Allow,
    Ctx,
    EntityNotFoundError,
    ForbiddenError,
    ID,
    Order,
    Permission,
    RequestContext,
    TransactionalConnection,
    UnauthorizedError,
    UserInputError,
} from '@vendure/core';

import { OrderRefundResult, WechatpayService, BarePaymentInput } from './wechatpay.service';

@Resolver()
export class WechatpayShopResolver {
    constructor(
        private wechatpayService: WechatpayService,
        private connection: TransactionalConnection,
    ) {}

    @Mutation()
    @Allow(Permission.Authenticated)
    wechatpayCreatePayment(
        @Ctx() ctx: RequestContext,
        @Args('input') input: BarePaymentInput,
    ): Promise<unknown> {
        // 传 ctx：按当前请求渠道取该租户的商户凭证与回调地址
        return this.wechatpayService.createBarePayment(input, ctx);
    }

    /**
     * 顾客自助补退款：已取消订单若存在「微信已收款但未退」的情况（取消时回调还没到），
     * 顾客可在订单详情点「再次发起退款」。服务端用固定 out_refund_no（AUTO-订单号）幂等发起，
     * 重复点击不会重复退款（已受理则直接返回受理态）。
     */
    @Mutation()
    @Allow(Permission.Authenticated)
    async wechatpayRequestOrderRefund(
        @Ctx() ctx: RequestContext,
        @Args('orderId') orderId: ID,
    ): Promise<OrderRefundResult> {
        if (!ctx.activeUserId) {
            throw new UnauthorizedError();
        }
        const order = await this.connection.getRepository(ctx, Order).findOne({
            where: { id: orderId },
            relations: ['customer', 'customer.user', 'payments'],
        });
        if (!order) {
            throw new EntityNotFoundError('Order', orderId);
        }
        // 归属校验：order.customer 与 activeUser 之间只能经 customer.user 比对
        const ownerUserId = (order.customer as any)?.user?.id;
        if (ownerUserId == null || String(ownerUserId) !== String(ctx.activeUserId)) {
            throw new ForbiddenError();
        }
        if (order.state !== 'Cancelled') {
            throw new UserInputError('该订单未取消，无需发起退款');
        }
        return this.wechatpayService.refundCancelledOrder(ctx, order.code);
    }
}
