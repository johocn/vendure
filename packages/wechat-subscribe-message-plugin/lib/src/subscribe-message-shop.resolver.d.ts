import { RequestContext } from '@vendure/core';
import { ConfirmWechatSubscribeAuthInput, SubscribeMessageService } from './subscribe-message.service';
/**
 * C 端一次性订阅消息授权入口。
 *
 * - 生成授权链接：必须登录，绑定当前 customer，写入一条 pending 授权记录；
 * - 授权回调确认：微信回跳后的页面调用，凭 reserved 随机串确认，允许匿名
 *   （回跳发生在整页刷新后，登录态可能尚未恢复；reserved 不可猜测，且只更新已存在记录）。
 */
export declare class SubscribeMessageShopResolver {
    private subscribeMessageService;
    constructor(subscribeMessageService: SubscribeMessageService);
    createWechatSubscribeAuthUrl(ctx: RequestContext, redirectUrl?: string, purpose?: string): Promise<{
        scene: number;
        url: string;
    }>;
    confirmWechatSubscribeAuth(ctx: RequestContext, input: ConfirmWechatSubscribeAuthInput): Promise<boolean>;
}
