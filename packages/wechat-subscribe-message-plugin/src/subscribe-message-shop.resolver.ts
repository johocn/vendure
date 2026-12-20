import { Args, Mutation, Resolver } from '@nestjs/graphql';
import { Allow, Ctx, Permission, RequestContext } from '@vendure/core';

import { ConfirmWechatSubscribeAuthInput, SubscribeMessageService } from './subscribe-message.service';

/**
 * C 端一次性订阅消息授权入口。
 *
 * - 生成授权链接：必须登录，绑定当前 customer，写入一条 pending 授权记录；
 * - 授权回调确认：微信回跳后的页面调用，凭 reserved 随机串确认，允许匿名
 *   （回跳发生在整页刷新后，登录态可能尚未恢复；reserved 不可猜测，且只更新已存在记录）。
 */
@Resolver()
export class SubscribeMessageShopResolver {
    constructor(private subscribeMessageService: SubscribeMessageService) {}

    @Mutation()
    @Allow(Permission.Authenticated)
    async createWechatSubscribeAuthUrl(
        @Ctx() ctx: RequestContext,
        @Args('redirectUrl', { nullable: true }) redirectUrl?: string,
        @Args('purpose', { nullable: true }) purpose?: string,
    ): Promise<{ scene: number; url: string }> {
        return this.subscribeMessageService.createAuthUrl(ctx, redirectUrl, purpose);
    }

    @Mutation()
    @Allow(Permission.Public)
    async confirmWechatSubscribeAuth(
        @Ctx() ctx: RequestContext,
        @Args('input') input: ConfirmWechatSubscribeAuthInput,
    ): Promise<boolean> {
        return this.subscribeMessageService.confirmAuth(ctx, input);
    }
}
