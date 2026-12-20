import { randomBytes } from 'crypto';
import { Inject, Injectable } from '@nestjs/common';
import { In } from 'typeorm';
import {
    Customer,
    CustomerService,
    Fulfillment,
    ForbiddenError,
    ID,
    ListQueryBuilder,
    ListQueryOptions,
    Logger,
    Order,
    PaginatedList,
    Refund,
    RequestContext,
    TransactionalConnection,
    UserInputError,
} from '@vendure/core';

import { loggerCtx, SUBSCRIBE_MESSAGE_PLUGIN_OPTIONS, WECHAT_MESSAGE_PROVIDER } from './constants';
import { SubscribeMessageLog } from './subscribe-message-log.entity';
import { WechatSubscribeScene } from './wechat-subscribe-scene.entity';
import {
    SendSubscribeMessageInput,
    WechatMessageProvider,
} from './wechat-message-provider';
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

@Injectable()
export class SubscribeMessageService {
    constructor(
        private connection: TransactionalConnection,
        private customerService: CustomerService,
        private listQueryBuilder: ListQueryBuilder,
        @Inject(WECHAT_MESSAGE_PROVIDER) private provider: WechatMessageProvider,
        @Inject(SUBSCRIBE_MESSAGE_PLUGIN_OPTIONS) private options: WechatSubscribeMessagePluginOptions,
    ) {}

    // ===== 业务入口 =====

    async sendOrderPaidMessage(ctx: RequestContext, order: Order): Promise<void> {
        const templateId = this.getChannelTemplateId(ctx, 'orderPaidTemplateId');
        if (!templateId) {
            Logger.debug(`Channel ${ctx.channelId} has no orderPaidTemplateId, skip`, loggerCtx);
            return;
        }
        const data = {
            content: {
                value: `您的订单${order.code}已支付成功，实付金额${this.formatMoney(order.total, ctx)}。`,
            },
        };
        await this.dispatchForOrder(ctx, order, templateId, data);
    }

    async sendOrderShippedMessage(
        ctx: RequestContext,
        order: Order,
        fulfillment?: Fulfillment,
    ): Promise<void> {
        const templateId = this.getChannelTemplateId(ctx, 'orderShippedTemplateId');
        if (!templateId) {
            Logger.debug(`Channel ${ctx.channelId} has no orderShippedTemplateId, skip`, loggerCtx);
            return;
        }
        const f = fulfillment ?? (await this.getLatestFulfillment(ctx, order));
        const data = {
            content: {
                value: `您的订单${order.code}已发货，${f?.method || '物流'}，运单号${f?.trackingCode || '暂无'}。`,
            },
        };
        await this.dispatchForOrder(ctx, order, templateId, data);
    }

    async sendOrderDeliveredMessage(ctx: RequestContext, order: Order): Promise<void> {
        const templateId = this.getChannelTemplateId(ctx, 'orderDeliveredTemplateId');
        if (!templateId) {
            Logger.debug(`Channel ${ctx.channelId} has no orderDeliveredTemplateId, skip`, loggerCtx);
            return;
        }
        const data = {
            content: { value: `您的订单${order.code}已签收，感谢您的购买。` },
        };
        await this.dispatchForOrder(ctx, order, templateId, data);
    }

    async sendOrderRefundedMessage(
        ctx: RequestContext,
        order: Order,
        refund: Refund,
    ): Promise<void> {
        const templateId = this.getChannelTemplateId(ctx, 'orderRefundedTemplateId');
        if (!templateId) {
            Logger.debug(`Channel ${ctx.channelId} has no orderRefundedTemplateId, skip`, loggerCtx);
            return;
        }
        const data = {
            content: { value: `您的订单${order.code}退款${this.formatMoney(refund.total, ctx)}已处理。` },
        };
        await this.dispatchForOrder(ctx, order, templateId, data);
    }

    async sendCustomMessage(
        ctx: RequestContext,
        customerId: ID,
        templateId: string,
        data: Record<string, { value: string; color?: string }>,
        page?: string,
    ): Promise<SubscribeMessageLog> {
        const openid = await this.getOpenidByCustomer(ctx, customerId);
        if (!openid) {
            Logger.warn(`Customer ${customerId} has no wechat openid, skip`, loggerCtx);
            throw new Error(`Customer ${customerId} has no wechat openid`);
        }
        return this.sendAndLog(ctx, Number(customerId), openid, templateId, data, page);
    }

    /**
     * 骑手位置提醒（一次性订阅）。
     *
     * 由 RiderLocationPushJob 每 5 分钟对「配送中且骑手有坐标」的订单调用一次。
     * 微信一次性订阅每次授权只能下发 1 条，因此这里只消耗「授权过同一模板」的配额：
     * 没有配额返回 no_quota，由 C 端提示用户再次订阅，绝不重复下发。
     */
    async sendRiderLocationMessage(
        ctx: RequestContext,
        order: { id: ID; code: string; customerId: ID | null | undefined },
    ): Promise<SubscribeDispatchResult> {
        const templateId = this.getRiderLocationTemplateId(ctx);
        if (!templateId) {
            Logger.debug(`Channel ${ctx.channelId} has no riderLocationTemplateId, skip`, loggerCtx);
            return 'no_template';
        }
        if (!order.customerId) {
            Logger.debug(`Order ${order.code} has no customer, skip rider location message`, loggerCtx);
            return 'no_customer';
        }
        const keys = this.resolveRiderLocationFieldKeys(ctx);
        const time = this.formatTimeNow();
        // 服务号订阅模板默认只有一个 content 字段（实测 n3s36... 即 {{content.DATA}}）；
        // 若运营配了两个字段则按「配送状态 + 时间」分别填充。
        const data: Record<string, { value: string }> = {};
        if (keys.length <= 1) {
            data[keys[0] ?? 'content'] = {
                value: `骑手正在配送（${time} 更新），点击查看实时位置`,
            };
        } else {
            data[keys[0]] = { value: '骑手正在配送，点击查看位置' };
            data[keys[1]] = { value: this.formatDateTimeNow() };
        }
        return this.dispatchToCustomer(
            ctx,
            Number(order.customerId),
            order.code,
            templateId,
            data,
            this.resolveRiderLocationUrl(ctx, order.code),
        );
    }

    // ===== 一次性订阅授权 =====

    /**
     * 生成一次性订阅授权链接并落库 pending 记录。
     * 微信 scene 仅允许 0-10000 整型，且同用户同 scene 多次授权不累积下发权限，
     * 故为每次授权分配该用户当前未占用的 scene；回调匹配使用 reserved 随机串。
     */
    async createAuthUrl(
        ctx: RequestContext,
        redirectUrl?: string,
        purpose?: string | null,
    ): Promise<WechatSubscribeAuthUrl> {
        const customer = await this.getActiveCustomer(ctx);
        if (!customer) {
            throw new ForbiddenError();
        }
        const isRiderLocation = purpose === 'riderLocation';
        const templateId = isRiderLocation
            ? this.getRiderLocationTemplateId(ctx)
            : this.getOneTimeTemplateId(ctx);
        if (!templateId) {
            throw new UserInputError(
                isRiderLocation
                    ? '当前店铺未配置骑手位置提醒模板'
                    : '当前店铺未配置一次性订阅消息模板',
            );
        }
        const appId = this.readWechatAppId(ctx);
        if (!appId) {
            throw new UserInputError('当前店铺未配置微信服务号 AppID');
        }

        const scene = await this.allocateScene(ctx, Number(customer.id));
        const reserved = randomBytes(16).toString('hex');
        const record = new WechatSubscribeScene({
            customerId: Number(customer.id),
            scene,
            reserved,
            templateId,
            status: 'pending',
            channelId: Number(ctx.channelId),
        });
        await this.connection.getRepository(ctx, WechatSubscribeScene).save(record);

        const redirect = this.normalizeRedirectUrl(ctx, redirectUrl);
        const url =
            'https://mp.weixin.qq.com/mp/subscribemsg' +
            `?action=get_confirm&appid=${encodeURIComponent(appId)}` +
            `&scene=${scene}` +
            `&template_id=${encodeURIComponent(templateId)}` +
            `&redirect_url=${encodeURIComponent(redirect)}` +
            `&reserved=${encodeURIComponent(reserved)}#wechat_redirect`;
        return { scene, url };
    }

    /**
     * 微信授权回跳后确认。confirm 时写入 openid 并置为 authorized；
     * cancel 时置为 cancelled。重复回跳幂等。
     */
    async confirmAuth(ctx: RequestContext, input: ConfirmWechatSubscribeAuthInput): Promise<boolean> {
        if (!input?.reserved) return false;
        const repo = this.connection.getRepository(ctx, WechatSubscribeScene);
        const record = await repo.findOne({ where: { reserved: input.reserved } });
        if (!record) return false;

        // 已确认/已使用的记录重复回跳：保持原结果，不重复覆盖
        if (record.status === 'authorized' || record.status === 'used') {
            return record.action === 'confirm';
        }
        if (record.status === 'cancelled') return false;

        const action = String(input.action || '').toLowerCase();
        if (action !== 'confirm') {
            record.status = 'cancelled';
            record.action = action || 'cancel';
            record.openid = input.openid ?? null;
            await repo.save(record);
            return false;
        }
        if (!input.openid) return false;
        if (input.templateId && input.templateId !== record.templateId) return false;
        if (input.scene != null && Number(input.scene) !== record.scene) return false;

        record.status = 'authorized';
        record.action = 'confirm';
        record.openid = input.openid;
        record.authorizedAt = new Date();
        await repo.save(record);
        return true;
    }

    // ===== Admin 查询 =====

    async getSendLogs(
        ctx: RequestContext,
        options?: SubscribeMessageLogListOptions,
    ): Promise<PaginatedList<SubscribeMessageLog>> {
        return this.listQueryBuilder
            .build(SubscribeMessageLog, options, {
                ctx,
                relations: ['channels'],
                channelId: ctx.channelId,
            })
            .getManyAndCount()
            .then(([items, totalItems]) => ({ items, totalItems }));
    }

    // ===== 内部实现 =====

    private async dispatchForOrder(
        ctx: RequestContext,
        order: Order,
        templateId: string,
        data: Record<string, { value: string; color?: string }>,
    ): Promise<SubscribeDispatchResult> {
        const customer = order.customer;
        if (!customer) {
            Logger.debug(`Order ${order.code} has no customer, skip subscribe message`, loggerCtx);
            return 'no_customer';
        }
        return this.dispatchToCustomer(ctx, Number(customer.id), order.code, templateId, data);
    }

    /**
     * 用「已授权未消费」的配额下发一条消息。
     *
     * templateId 参与匹配：微信要求下发模板与用户授权时的模板一致，否则字段校验失败（47003），
     * 所以只消耗同模板的授权，避免「授权了 A 模板却被 B 模板的字段消费掉」。
     */
    private async dispatchToCustomer(
        ctx: RequestContext,
        customerId: number,
        orderCode: string,
        templateId: string,
        data: Record<string, { value: string; color?: string }>,
        pageOverride?: string,
    ): Promise<SubscribeDispatchResult> {
        // 一次性订阅：必须使用用户已授权且未消费的 scene；没有授权则不下发。
        const scene = await this.findAuthorizedScene(ctx, customerId, templateId);
        if (!scene?.openid) {
            Logger.debug(
                `Customer ${customerId} of order ${orderCode} has no authorized subscribe scene, skip`,
                loggerCtx,
            );
            return 'no_quota';
        }

        try {
            const log = await this.sendAndLog(
                ctx,
                customerId,
                scene.openid,
                scene.templateId || templateId,
                data,
                pageOverride ?? this.resolveOrderUrl(ctx, orderCode),
                scene.scene,
            );
            if (log.status === 'sent') {
                await this.finishScene(ctx, scene.id, 'used');
                return 'sent';
            }
            await this.finishScene(ctx, scene.id, 'failed', log.errorMsg);
            return 'failed';
        } catch (e: any) {
            await this.finishScene(ctx, scene.id, 'failed', e?.message ?? String(e)).catch(() => undefined);
            Logger.error(
                `Failed to send subscribe message for order ${orderCode}: ${e?.message ?? e}`,
                loggerCtx,
            );
            return 'failed';
        }
    }

    private async sendAndLog(
        ctx: RequestContext,
        customerId: number,
        openid: string,
        templateId: string,
        data: Record<string, { value: string; color?: string }>,
        page?: string,
        scene?: number,
    ): Promise<SubscribeMessageLog> {
        const miniprogramState = this.resolveMiniprogramState(ctx);
        const log = new SubscribeMessageLog({
            customerId,
            openid,
            templateId,
            data,
            status: 'pending',
            page: page ?? null,
            miniprogramState: miniprogramState ?? null,
        });
        log.channels = [ctx.channel];
        await this.connection.getRepository(ctx, SubscribeMessageLog).save(log);

        const input: SendSubscribeMessageInput = {
            openid,
            templateId,
            data,
            page: page ?? undefined,
            miniprogramState: miniprogramState ?? undefined,
            scene,
        };
        const result = await this.provider.sendSubscribeMessage(ctx, input);

        log.status = result.success ? 'sent' : 'failed';
        log.msgId = result.msgId ?? null;
        log.errorMsg = result.error ?? null;
        log.sentAt = result.success ? new Date() : undefined;
        await this.connection.getRepository(ctx, SubscribeMessageLog).save(log);

        if (!result.success) {
            Logger.warn(
                `Subscribe message to customer ${customerId} (template ${templateId}) failed: ${result.error}`,
                loggerCtx,
            );
        } else {
            Logger.info(
                `Subscribe message sent to customer ${customerId} (msgid=${result.msgId})`,
                loggerCtx,
            );
        }
        return log;
    }

    private async getLatestFulfillment(
        ctx: RequestContext,
        order: Order,
    ): Promise<Fulfillment | null> {
        return this.connection
            .getRepository(ctx, Fulfillment)
            .createQueryBuilder('f')
            .innerJoin('f.orders', 'order', 'order.id = :orderId', { orderId: order.id })
            .orderBy('f.createdAt', 'DESC')
            .getOne();
    }

    private async getOpenidByCustomer(
        ctx: RequestContext,
        customerId: ID,
    ): Promise<string | null> {
        const customer = await this.connection
            .getEntityOrThrow(ctx, Customer, customerId)
            .catch(() => null);
        if (!customer) return null;
        return this.readCustomerOpenid(customer);
    }

    private readCustomerOpenid(customer: any): string | null {
        const cf = customer?.customFields ?? {};
        // 服务号模板消息使用公众号 openid；小程序 openid 仅作兜底
        return cf.wechatOpenid || cf.wechatMiniOpenid || null;
    }

    private async getActiveCustomer(ctx: RequestContext): Promise<Customer | null> {
        if (!ctx.activeUserId) return null;
        return (await this.customerService.findOneByUserId(ctx, ctx.activeUserId)) ?? null;
    }

    /**
     * 一次性订阅模板 ID：优先使用独立字段，兼容已把模板 ID 写入四类订单事件字段的渠道。
     */
    private getOneTimeTemplateId(ctx: RequestContext): string | null {
        const cf = (ctx.channel as any)?.customFields ?? {};
        return (
            cf.subscribeMessageTemplateId ||
            cf.orderPaidTemplateId ||
            cf.orderShippedTemplateId ||
            cf.orderDeliveredTemplateId ||
            cf.orderRefundedTemplateId ||
            null
        );
    }

    /** 公众号 AppID（不加密；appSecret 由 Provider 自行解密） */
    private readWechatAppId(ctx: RequestContext): string | null {
        const overridesJson = (ctx.channel as any)?.customFields?.authConfig?.overridesJson;
        if (!overridesJson) return null;
        try {
            return JSON.parse(overridesJson)?.wechat?.appId || null;
        } catch {
            return null;
        }
    }

    /** 为该用户分配一个未被 pending/authorized 记录占用的 0-10000 场景值 */
    private async allocateScene(ctx: RequestContext, customerId: number): Promise<number> {
        const rows = await this.connection.getRepository(ctx, WechatSubscribeScene).find({
            where: { customerId, status: In(['pending', 'authorized']) },
            select: ['scene'],
        });
        const used = new Set(rows.map(r => r.scene));
        for (let i = 0; i < 50; i++) {
            const candidate = 1 + Math.floor(Math.random() * 10000);
            if (!used.has(candidate)) return candidate;
        }
        for (let i = 1; i <= 10000; i++) {
            if (!used.has(i)) return i;
        }
        throw new Error('订阅场景值已用尽');
    }

    /**
     * 回跳地址只允许与服务当前请求同域，避免开放重定向；
     * 同域时保留前端传入的 hash 路由（含 ?tenant=），否则回退到默认回调页。
     */
    private normalizeRedirectUrl(ctx: RequestContext, input?: string | null): string {
        const req: any = (ctx as any).req;
        const protoHeader = req?.headers?.['x-forwarded-proto'];
        const protocol = (Array.isArray(protoHeader) ? protoHeader[0] : protoHeader) || 'https';
        const host = req?.headers?.host || 'www.lindabang.cn';
        const fallback = `${protocol}://${host}/#/pkg-user/pages/subscribe-callback`;
        if (!input) return fallback;
        try {
            const parsed = new URL(input);
            if (!/^https?:$/.test(parsed.protocol)) return fallback;
            if (parsed.host !== host) return fallback;
            return parsed.toString();
        } catch {
            return fallback;
        }
    }

    /**
     * 取该客户最早一条已授权且未消费的 scene。
     * 不按 channelId 过滤：24 个租户共用同一服务号 AppID，授权对所有渠道有效；
     * 归属仍由 customerId 约束，不会跨用户串号。
     */
    private async findAuthorizedScene(
        ctx: RequestContext,
        customerId: number,
        templateId?: string,
    ): Promise<WechatSubscribeScene | null> {
        return this.connection.getRepository(ctx, WechatSubscribeScene).findOne({
            where: {
                customerId,
                status: 'authorized',
                ...(templateId ? { templateId } : {}),
            },
            order: { createdAt: 'ASC' },
        });
    }

    private async finishScene(
        ctx: RequestContext,
        id: ID,
        status: 'used' | 'failed',
        errorMsg?: string | null,
    ): Promise<void> {
        await this.connection.getRepository(ctx, WechatSubscribeScene).update(id, {
            status,
            usedAt: status === 'used' ? new Date() : undefined,
            errorMsg: errorMsg ?? null,
        });
    }

    /** 订阅消息跳转链接：一次性订阅接口只支持完整 URL（公众号图文/网页） */
    private resolveOrderUrl(ctx: RequestContext, orderCode: string): string | undefined {
        const pagePath = `/#/pkg-order/pages/order-detail?code=${encodeURIComponent(orderCode)}`;
        // 优先用事件请求的 host（C 端接口与站点同域，天然区分租户域名）
        const req: any = (ctx as any).req;
        const host = req?.headers?.host;
        if (host) {
            const protoHeader = req?.headers?.['x-forwarded-proto'];
            const protocol = (Array.isArray(protoHeader) ? protoHeader[0] : protoHeader) || 'https';
            return `${protocol}://${host}${pagePath}`;
        }
        // 无请求上下文（定时任务等）时回退到配置的站点地址
        const configured = process.env.PUBLIC_STOREFRONT_URL || this.resolvePage(ctx);
        if (configured && /^https?:\/\//i.test(configured)) {
            return `${configured.replace(/\/$/, '')}${pagePath}`;
        }
        return undefined;
    }

    private getChannelTemplateId(
        ctx: RequestContext,
        field: string,
    ): string | null {
        const cf = (ctx.channel as any)?.customFields ?? {};
        return cf[field] ?? null;
    }

    /** 骑手位置提醒模板 ID（独立字段，不回落到订单事件模板，避免字段名不匹配） */
    private getRiderLocationTemplateId(ctx: RequestContext): string | null {
        return this.getChannelTemplateId(ctx, 'riderLocationTemplateId');
    }

    /**
     * 骑手位置提醒的跳转地址。
     * 外卖 H5 挂在站点子路径（如 /waimai/），与订单事件消息的站点根路径不同，
     * 因此用渠道字段单独配置，{code} 替换为订单号；未配置时回落到订单详情地址。
     */
    private resolveRiderLocationUrl(ctx: RequestContext, orderCode: string): string | undefined {
        const template = this.getChannelTemplateId(ctx, 'riderLocationUrlTemplate');
        const code = encodeURIComponent(orderCode);
        if (template) return template.split('{code}').join(code);
        return this.resolveOrderUrl(ctx, orderCode);
    }

    /**
     * 骑手位置模板字段名：逗号分隔。服务号「订阅模板消息」只有一个 content 字段，
     * 因此默认 ['content']；模板字段不同（如 thing1,time2）时由运营在渠道上改配，无需改代码。
     */
    private resolveRiderLocationFieldKeys(ctx: RequestContext): string[] {
        const raw = (ctx.channel as any)?.customFields?.riderLocationFieldKeys;
        const keys = String(raw ?? '')
            .split(',')
            .map(k => k.trim())
            .filter(Boolean);
        return keys.length ? keys : ['content'];
    }

    private resolvePage(ctx: RequestContext): string | undefined {
        const cf = (ctx.channel as any)?.customFields ?? {};
        return cf.subscribeMessagePage ?? this.options.defaultPage ?? undefined;
    }

    private resolveMiniprogramState(ctx: RequestContext): string | undefined {
        const cf = (ctx.channel as any)?.customFields ?? {};
        return (
            cf.subscribeMessageMiniprogramState ??
            this.options.defaultMiniprogramState ??
            'formal'
        );
    }

    private formatMoney(amount: number | undefined | null, ctx: RequestContext): string {
        const value = (amount ?? 0) / 100;
        const currency = ctx.currencyCode ?? 'CNY';
        const symbol = currency === 'CNY' ? '¥' : '';
        return `${symbol}${value.toFixed(2)}`;
    }

    private formatDate(date: Date): string {
        const pad = (n: number) => String(n).padStart(2, '0');
        return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
    }

    /** 微信 time 类型字段：YYYY-MM-DD HH:mm（不带秒） */
    private formatDateTimeNow(): string {
        const pad = (n: number) => String(n).padStart(2, '0');
        const now = new Date();
        return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
    }

    /** 内容里的时间戳：HH:mm */
    private formatTimeNow(): string {
        const pad = (n: number) => String(n).padStart(2, '0');
        const now = new Date();
        return `${pad(now.getHours())}:${pad(now.getMinutes())}`;
    }
}
