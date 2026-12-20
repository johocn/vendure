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
/**
 * 一次性订阅授权用途，决定授权链接使用哪个模板 ID：
 * - default：订单事件通知（沿用渠道既有模板链）
 * - riderLocation：骑手位置提醒（每 5 分钟一条推送）
 */
export type WechatSubscribePurpose = 'default' | 'riderLocation';
/**
 * 单次下发结果。
 * - sent：已下发，并消耗掉一条用户授权配额
 * - no_quota：用户没有可用授权（一次性订阅需用户再次确认）
 * - no_template：渠道未配置对应模板
 * - no_customer：订单没有客户
 * - failed：微信接口返回失败（配额已置 failed，不再重试）
 */
export type SubscribeDispatchResult = 'sent' | 'no_quota' | 'no_template' | 'no_customer' | 'failed';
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
     * 骑手位置提醒（一次性订阅）。
     *
     * 由 RiderLocationPushJob 每 5 分钟对「配送中且骑手有坐标」的订单调用一次。
     * 微信一次性订阅每次授权只能下发 1 条，因此这里只消耗「授权过同一模板」的配额：
     * 没有配额返回 no_quota，由 C 端提示用户再次订阅，绝不重复下发。
     */
    sendRiderLocationMessage(ctx: RequestContext, order: {
        id: ID;
        code: string;
        customerId: ID | null | undefined;
    }): Promise<SubscribeDispatchResult>;
    /**
     * 生成一次性订阅授权链接并落库 pending 记录。
     * 微信 scene 仅允许 0-10000 整型，且同用户同 scene 多次授权不累积下发权限，
     * 故为每次授权分配该用户当前未占用的 scene；回调匹配使用 reserved 随机串。
     */
    createAuthUrl(ctx: RequestContext, redirectUrl?: string, purpose?: string | null): Promise<WechatSubscribeAuthUrl>;
    /**
     * 微信授权回跳后确认。confirm 时写入 openid 并置为 authorized；
     * cancel 时置为 cancelled。重复回跳幂等。
     */
    confirmAuth(ctx: RequestContext, input: ConfirmWechatSubscribeAuthInput): Promise<boolean>;
    getSendLogs(ctx: RequestContext, options?: SubscribeMessageLogListOptions): Promise<PaginatedList<SubscribeMessageLog>>;
    private dispatchForOrder;
    /**
     * 用「已授权未消费」的配额下发一条消息。
     *
     * templateId 参与匹配：微信要求下发模板与用户授权时的模板一致，否则字段校验失败（47003），
     * 所以只消耗同模板的授权，避免「授权了 A 模板却被 B 模板的字段消费掉」。
     */
    private dispatchToCustomer;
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
    /** 骑手位置提醒模板 ID（独立字段，不回落到订单事件模板，避免字段名不匹配） */
    private getRiderLocationTemplateId;
    /**
     * 骑手位置提醒的跳转地址。
     * 外卖 H5 挂在站点子路径（如 /waimai/），与订单事件消息的站点根路径不同，
     * 因此用渠道字段单独配置，{code} 替换为订单号；未配置时回落到订单详情地址。
     */
    private resolveRiderLocationUrl;
    /**
     * 骑手位置模板字段名：逗号分隔。服务号「订阅模板消息」只有一个 content 字段，
     * 因此默认 ['content']；模板字段不同（如 thing1,time2）时由运营在渠道上改配，无需改代码。
     */
    private resolveRiderLocationFieldKeys;
    private resolvePage;
    private resolveMiniprogramState;
    private formatMoney;
    private formatDate;
    /** 微信 time 类型字段：YYYY-MM-DD HH:mm（不带秒） */
    private formatDateTimeNow;
    /** 内容里的时间戳：HH:mm */
    private formatTimeNow;
}
