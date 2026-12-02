import { CustomerService, Fulfillment, ID, ListQueryBuilder, ListQueryOptions, Order, PaginatedList, Refund, RequestContext, TransactionalConnection } from '@vendure/core';
import { SubscribeMessageLog } from './subscribe-message-log.entity';
import { WechatMessageProvider } from './wechat-message-provider';
import { WechatSubscribeMessagePluginOptions } from './types';
export interface SubscribeMessageLogListOptions extends ListQueryOptions<SubscribeMessageLog> {
    customerId?: ID;
    status?: string;
}
export interface ConfirmWechatSubscribeAuthInput {
    /** 生成授权链接时下发的随机串，微信回跳时原样带回 */
    reserved: string;
    /** 用户确认授权时微信返回的公众号 openid */
    openid?: string | null;
    templateId?: string | null;
    /** confirm / cancel */
    action: string;
    scene?: number | null;
}
export interface WechatSubscribeAuthUrl {
    scene: number;
    url: string;
}
export declare class SubscribeMessageService {
    private connection;
    private customerService;
    private listQueryBuilder;
    private provider;
    private options;
    constructor(connection: TransactionalConnection, customerService: CustomerService, listQueryBuilder: ListQueryBuilder, provider: WechatMessageProvider, options: WechatSubscribeMessagePluginOptions);
    sendOrderPaidMessage(ctx: RequestContext, order: Order): Promise<void>;
    sendOrderShippedMessage(ctx: RequestContext, order: Order, fulfillment?: Fulfillment): Promise<void>;
    sendOrderDeliveredMessage(ctx: RequestContext, order: Order): Promise<void>;
    sendOrderRefundedMessage(ctx: RequestContext, order: Order, refund: Refund): Promise<void>;
    sendCustomMessage(ctx: RequestContext, customerId: ID, templateId: string, data: Record<string, {
        value: string;
        color?: string;
    }>, page?: string): Promise<SubscribeMessageLog>;
    /**
     * 生成一次性订阅授权链接并落库 pending 记录。
     * 微信 scene 仅允许 0-10000 整型，且同用户同 scene 多次授权不累积下发权限，
     * 故为每次授权分配该用户当前未占用的 scene；回调匹配使用 reserved 随机串。
     */
    createAuthUrl(ctx: RequestContext, redirectUrl?: string): Promise<WechatSubscribeAuthUrl>;
    /**
     * 微信授权回跳后确认。confirm 时写入 openid 并置为 authorized；
     * cancel 时置为 cancelled。重复回跳幂等。
     */
    confirmAuth(ctx: RequestContext, input: ConfirmWechatSubscribeAuthInput): Promise<boolean>;
    getSendLogs(ctx: RequestContext, options?: SubscribeMessageLogListOptions): Promise<PaginatedList<SubscribeMessageLog>>;
    private dispatchForOrder;
    private sendAndLog;
    private getLatestFulfillment;
    private getOpenidByCustomer;
    private readCustomerOpenid;
    private getActiveCustomer;
    /**
     * 一次性订阅模板 ID：优先使用独立字段，兼容已把模板 ID 写入四类订单事件字段的渠道。
     */
    private getOneTimeTemplateId;
    /** 公众号 AppID（不加密；appSecret 由 Provider 自行解密） */
    private readWechatAppId;
    /** 为该用户分配一个未被 pending/authorized 记录占用的 0-10000 场景值 */
    private allocateScene;
    /**
     * 回跳地址只允许与服务当前请求同域，避免开放重定向；
     * 同域时保留前端传入的 hash 路由（含 ?tenant=），否则回退到默认回调页。
     */
    private normalizeRedirectUrl;
    /**
     * 取该客户最早一条已授权且未消费的 scene。
     * 不按 channelId 过滤：24 个租户共用同一服务号 AppID，授权对所有渠道有效；
     * 归属仍由 customerId 约束，不会跨用户串号。
     */
    private findAuthorizedScene;
    private finishScene;
    /** 订阅消息跳转链接：一次性订阅接口只支持完整 URL（公众号图文/网页） */
    private resolveOrderUrl;
    private getChannelTemplateId;
    private resolvePage;
    private resolveMiniprogramState;
    private formatMoney;
    private formatDate;
}
