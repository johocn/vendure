import { ID, RequestContext, TransactionalConnection } from '@vendure/core';
import { OrderRefundResult, WechatpayService, BarePaymentInput } from './wechatpay.service';
export declare class WechatpayShopResolver {
    private wechatpayService;
    private connection;
    constructor(wechatpayService: WechatpayService, connection: TransactionalConnection);
    wechatpayCreatePayment(ctx: RequestContext, input: BarePaymentInput): Promise<unknown>;
    /**
     * 顾客自助补退款：已取消订单若存在「微信已收款但未退」的情况（取消时回调还没到），
     * 顾客可在订单详情点「再次发起退款」。服务端用固定 out_refund_no（AUTO-订单号）幂等发起，
     * 重复点击不会重复退款（已受理则直接返回受理态）。
     */
    wechatpayRequestOrderRefund(ctx: RequestContext, orderId: ID): Promise<OrderRefundResult>;
}
