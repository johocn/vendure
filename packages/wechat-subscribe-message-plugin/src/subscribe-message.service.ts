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

    // ===== 一次性订阅授权 =====

    /**
     * 生成一次性订阅授权链接并落库 pending 记录。
     * 微信 scene 仅允许 0-10000 整型，且同用户同 scene 多次授权不累积下发权限，
     * 故为每次授权分配该用户当前未占用的 scene；回调匹配使用 reserved 随机串。
     */
    async createAuthUrl(ctx: RequestContext, redirectUrl?: string): Promise<WechatSubscribeAuthUrl> {
        const customer = await this.getActiveCustomer(ctx);
        if (!customer) {
            throw new ForbiddenError();
        }
        const templateId = this.getOneTimeTemplateId(ctx);
        if (!templateId) {
            throw new UserInputError('当前店铺未配置一次性订阅消息模板');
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
    ): Promise<void> {
        const customer = order.customer;
        if (!customer) {
            Logger.debug(`Order ${order.code} has no customer, skip subscribe message`, loggerCtx);
            return;
        }

        // 一次性订阅：必须使用用户已授权且未消费的 scene；没有授权则不下发。
        const scene = await this.findAuthorizedScene(ctx, Number(customer.id));
        if (!scene?.openid) {
            Logger.debug(
                `Customer ${customer.id} of order ${order.code} has no authorized subscribe scene, skip`,
                loggerCtx,
            );
            return;
        }

        try {
            const log = await this.sendAndLog(
                ctx,
                Number(customer.id),
                scene.openid,
                scene.templateId || templateId,
                data,
                this.resolveOrderUrl(ctx, order),
                scene.scene,
            );
            if (log.status === 'sent') {
                await this.finishScene(ctx, scene.id, 'used');
            } else {
                await this.finishScene(ctx, scene.id, 'failed', log.errorMsg);
            }
        } catch (e: any) {
            await this.finishScene(ctx, scene.id, 'failed', e?.message ?? String(e)).catch(() => undefined);
            Logger.error(
                `Failed to send subscribe message for order ${order.code}: ${e?.message ?? e}`,
                loggerCtx,
            );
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
    ): Promise<WechatSubscribeScene | null> {
        return this.connection.getRepository(ctx, WechatSubscribeScene).findOne({
            where: {
                customerId,
                status: 'authorized',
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
    private resolveOrderUrl(ctx: RequestContext, order: Order): string | undefined {
        const pagePath = `/#/pkg-order/pages/order-detail?code=${encodeURIComponent(order.code)}`;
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
}
