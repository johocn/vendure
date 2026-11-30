"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.CampusNotifyService = void 0;
const common_1 = require("@nestjs/common");
const core_1 = require("@vendure/core");
const campus_config_service_1 = require("./campus-config.service");
const campus_sms_service_1 = require("./campus-sms.service");
const compensation_task_service_1 = require("./compensation-task.service");
const telemetry_entities_1 = require("./telemetry.entities");
/** 触点 → 配置实体模板字段（值 = SSO msg-template 的 templateCode；未配置 = 该节点静默跳过） */
const TEMPLATE_FIELD = {
    orderAccepted: 'notifyTemplateAccepted',
    riderAssigned: 'notifyTemplateRiderAssigned',
    cookingDone: 'notifyTemplateCookingDone',
    orderDelivered: 'notifyTemplateDelivered',
    exceptionHandled: 'notifyTemplateExceptionHandled',
    arrivedHandover: 'notifyTemplateArrivedHandover',
    deliveryFallback: 'notifyTemplateDeliveryFallback',
    orderPlaced: 'notifyTemplateOrderPlaced',
    paymentPending: 'notifyTemplatePaymentPending',
    orderCancelled: 'notifyTemplateCancelled',
    afterSales: 'notifyTemplateAfterSales',
    addressChanged: 'notifyTemplateAddressChanged',
};
/** 售后类型短语（微信 phrase 占位符 ≤5 字符） */
const AFTER_SALE_TYPE = {
    exceptionHandled: '异常已处理',
    afterSales: '进度更新',
};
/** 短信兜底文案（公众号模板消息不可用时发送，未配置短信网关则静默跳过） */
const SMS_EVENT_LABEL = {
    orderAccepted: '商家已接单',
    riderAssigned: '骑手已接单',
    cookingDone: '餐品已出餐',
    orderDelivered: '订单已送达',
    exceptionHandled: '异常已处理',
    arrivedHandover: '已到校园交接点',
    deliveryFallback: '配送方式调整',
    orderPlaced: '下单成功',
    paymentPending: '待付款提醒',
    orderCancelled: '订单已取消',
    afterSales: '售后进度更新',
    addressChanged: '收货地址已变更',
};
/** 微信侧可能没有对应模板的触点：模板消息不可用时降级为站内信（C 端消息中心），不发短信 */
const INAPP_FALLBACK_EVENTS = new Set([
    'arrivedHandover',
    'deliveryFallback',
]);
// F7 最小补发：进程内重试 + 退避（首推失败不再只留一条日志）。
// 不落库（1G 小机避免加表/迁移）；dedupe_key 固定为 campus:{event}:{orderId}，
// SSO msg-job 侧按 key 幂等 → 超时重发不会产生重复消息。
const SEND_ATTEMPTS = 3;
const SEND_BACKOFF_MS = [2000, 8000];
const SEND_TIMEOUT_MS = 10000;
/**
 * 用户侧节点通知（公众号模板消息，经 zhao-sso 服务间 API 发送）。
 * 链路：customer.customFields.ssoId（SSO 用户 id）→ POST {SSO_NOTIFY_BASE_URL}/v1/msg/template-send
 * （app_code+app_secret bcrypt 鉴权）→ SSO msg-job 落库 → 按绑定表解析 openid → 微信模板消息。
 * 环境变量：SSO_NOTIFY_BASE_URL（如 https://h.joho.cn/api/zhao-sso）、SSO_NOTIFY_APP_CODE、SSO_NOTIFY_APP_SECRET。
 * 设计约束：fire-and-forget——模板未配置/用户无 ssoId/SSO 未配置/发送失败一律只记日志，绝不阻塞、绝不抛出到业务主流程。
 * 微信模板占位符映射由 SSO msg-template 的 wxTemplateFields 配置（name=微信占位符，key=本服务 params 键）。
 */
let CampusNotifyService = class CampusNotifyService {
    constructor(connection, config, sms, compensation, requestContextService) {
        this.connection = connection;
        this.config = config;
        this.sms = sms;
        this.compensation = compensation;
        this.requestContextService = requestContextService;
    }
    /** 重试任务使用的平台上下文（默认渠道），仅用于站内信落库（渠道取自任务记录） */
    async platformCtx() {
        return this.requestContextService.create({ apiType: 'admin' });
    }
    /** 发送节点通知（异步不等待，不抛错）。text：动态文案覆盖 status（如异常处置结果/改址新址，超 20 字符自动截断）；h5BaseUrl：配置后消息带 url 跳 H5 订单详情落地页；dedupeSuffix：同一订单多次同类事件（如多次改址）的幂等键后缀 */
    user(ctx, orderId, event, text, h5BaseUrl, dedupeSuffix) {
        void (async () => {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o, _p, _q, _r, _s, _t, _u, _v;
            try {
                const baseUrl = process.env.SSO_NOTIFY_BASE_URL;
                const appCode = process.env.SSO_NOTIFY_APP_CODE;
                const appSecret = process.env.SSO_NOTIFY_APP_SECRET;
                if (!baseUrl || !appCode || !appSecret) {
                    core_1.Logger.debug('SSO notify env not configured (SSO_NOTIFY_BASE_URL/APP_CODE/APP_SECRET), skip', 'CampusNotify');
                    await this.fallback(ctx, orderId, event, text);
                    return;
                }
                const cfg = await this.config.getConfig(ctx);
                const templateCode = cfg[TEMPLATE_FIELD[event]];
                if (!templateCode) {
                    core_1.Logger.debug(`channel ${ctx.channelId} has no ${TEMPLATE_FIELD[event]}, skip user notify`, 'CampusNotify');
                    await this.fallback(ctx, orderId, event, text);
                    return;
                }
                // join 一次取回，避免多关系 findOne 触发 RelationIdLoader 并行查询同一 pg client
                const order = await this.connection
                    .getRepository(ctx, core_1.Order)
                    .createQueryBuilder('o')
                    .leftJoinAndSelect('o.customer', 'customer')
                    .leftJoinAndSelect('o.lines', 'line')
                    .leftJoinAndSelect('line.productVariant', 'variant')
                    .where('o.id = :id', { id: orderId })
                    .getOne();
                const ssoId = (_b = (_a = order === null || order === void 0 ? void 0 : order.customer) === null || _a === void 0 ? void 0 : _a.customFields) === null || _b === void 0 ? void 0 : _b.ssoId;
                if (!order || ssoId == null || ssoId === '') {
                    core_1.Logger.debug(`order ${orderId} customer has no ssoId, skip user notify (${event})`, 'CampusNotify');
                    await this.fallback(ctx, orderId, event, text);
                    return;
                }
                // sso_user_id 必须是数字：非数字（脏数据/占位串）会让下游按 NaN 落库，这里提前拦下
                const ssoUserId = Number(ssoId);
                if (!Number.isFinite(ssoUserId)) {
                    core_1.Logger.warn(`order ${orderId} customer ssoId is not numeric (${String(ssoId)}), skip user notify (${event})`, 'CampusNotify');
                    await this.fallback(ctx, orderId, event, text);
                    return;
                }
                // 微信模板字段必填：按事件分型组装 params（与 sso_msg_templates.wx_template_fields 的 key 对应）
                const lines = (_c = order.lines) !== null && _c !== void 0 ? _c : [];
                const firstName = (_f = (_e = (_d = lines[0]) === null || _d === void 0 ? void 0 : _d.productVariant) === null || _e === void 0 ? void 0 : _e.name) !== null && _f !== void 0 ? _f : '商品';
                const itemName = (lines.length > 1 ? `${firstName} 等${lines.length}件` : firstName).slice(0, 20);
                const amount = (((_g = order.totalWithTax) !== null && _g !== void 0 ? _g : 0) / 100).toFixed(2);
                const params = event === 'orderCancelled'
                    ? { orderCode: order.code, itemName, refundAmount: amount }
                    : event === 'arrivedHandover'
                        ? { orderCode: order.code, itemName, handoverPoint: (text !== null && text !== void 0 ? text : '校园交接点').slice(0, 20) }
                        : event === 'deliveryFallback'
                            ? { orderCode: order.code, itemName, reason: (text !== null && text !== void 0 ? text : '配送方式调整').slice(0, 20) }
                            : event === 'addressChanged'
                                ? { orderCode: order.code, itemName, newAddress: (text !== null && text !== void 0 ? text : '').slice(0, 20) }
                                : event === 'afterSales' || event === 'exceptionHandled'
                                    ? {
                                        orderCode: order.code,
                                        itemName,
                                        afterSaleType: ((_h = text !== null && text !== void 0 ? text : AFTER_SALE_TYPE[event]) !== null && _h !== void 0 ? _h : '进度更新').slice(0, 5),
                                    }
                                    : { orderCode: order.code, itemName, amount, payMethod: '在线支付' };
                const link = h5BaseUrl
                    ? `${h5BaseUrl.replace(/\/$/, '')}/#/pkg-order/pages/order-detail?code=${order.code}`
                    : undefined;
                const payload = JSON.stringify({
                    app_code: appCode,
                    app_secret: appSecret,
                    sso_user_id: ssoUserId,
                    template_code: templateCode,
                    params,
                    link,
                    scene: `campus:${event}`,
                    dedupe_key: `campus:${event}:${orderId}${dedupeSuffix ? `:${dedupeSuffix}` : ''}`,
                });
                // 发送 + 退避重试：2s / 8s，单次超时 10s；dedupe_key 幂等，重发不产生重复消息
                let lastErr;
                for (let attempt = 1; attempt <= SEND_ATTEMPTS; attempt++) {
                    try {
                        if (attempt > 1) {
                            await new Promise(r => setTimeout(r, SEND_BACKOFF_MS[attempt - 2]));
                        }
                        const body = await this.sendOnce(baseUrl, payload);
                        core_1.Logger.info(`user notify ${event} sent for ${order.code} (job=${(_o = ((_l = (_k = (_j = body === null || body === void 0 ? void 0 : body.data) === null || _j === void 0 ? void 0 : _j.job) === null || _k === void 0 ? void 0 : _k.id) !== null && _l !== void 0 ? _l : (_m = body === null || body === void 0 ? void 0 : body.data) === null || _m === void 0 ? void 0 : _m.id)) !== null && _o !== void 0 ? _o : '?'} status=${(_t = (_r = (_q = (_p = body === null || body === void 0 ? void 0 : body.data) === null || _p === void 0 ? void 0 : _p.job) === null || _q === void 0 ? void 0 : _q.status) !== null && _r !== void 0 ? _r : (_s = body === null || body === void 0 ? void 0 : body.data) === null || _s === void 0 ? void 0 : _s.status) !== null && _t !== void 0 ? _t : '?'})`, 'CampusNotify');
                        return;
                    }
                    catch (e) {
                        lastErr = e;
                        core_1.Logger.warn(`user notify ${event} for order ${orderId} attempt ${attempt}/${SEND_ATTEMPTS} failed: ${(_u = e === null || e === void 0 ? void 0 : e.message) !== null && _u !== void 0 ? _u : e}`, 'CampusNotify');
                    }
                }
                core_1.Logger.error(`user notify ${event} for order ${orderId} dropped after ${SEND_ATTEMPTS} attempts: ${lastErr instanceof Error ? lastErr.message : lastErr}`, 'CampusNotify');
                await this.fallback(ctx, orderId, event, text);
            }
            catch (e) {
                core_1.Logger.warn(`user notify ${event} for order ${orderId} failed: ${(_v = e === null || e === void 0 ? void 0 : e.message) !== null && _v !== void 0 ? _v : e}`, 'CampusNotify');
            }
        })();
    }
    /** 模板消息不可用时的兜底：微信侧可能无模板的触点走站内信，其余维持短信兜底 */
    async fallback(ctx, orderId, event, text) {
        if (INAPP_FALLBACK_EVENTS.has(event)) {
            await this.recordFallback(ctx, orderId, event, 'inapp');
            await this.inAppFallback(ctx, orderId, event, text);
            return;
        }
        await this.recordFallback(ctx, orderId, event, 'sms');
        await this.smsFallback(ctx, orderId, event, text);
    }
    /** R6 兜底埋点：模板不可用时记录一次，巡检按日统计兜底量（CAMPUS_NOTIFY_STATS=false 关闭） */
    async recordFallback(ctx, orderId, event, kind) {
        var _a;
        if (process.env.CAMPUS_NOTIFY_STATS === 'false')
            return;
        try {
            const repo = this.connection.getRepository(ctx, telemetry_entities_1.CampusTrackEvent);
            await repo.save(repo.create({
                channelId: Number(ctx.channelId),
                customerId: null,
                sessionId: null,
                eventName: 'notify_delivery',
                page: null,
                props: { event, fallback: kind, orderId: Number(orderId) },
                ua: null,
                ip: null,
            }));
        }
        catch (e) {
            core_1.Logger.debug(`notify fallback stat failed: ${(_a = e === null || e === void 0 ? void 0 : e.message) !== null && _a !== void 0 ? _a : e}`, 'CampusNotify');
        }
    }
    /**
     * 站内信兜底：复用 message-plugin 的 Message/MessageDelivery（与 support.service 同范式）。
     * 未装 message-plugin / 订单或顾客缺失时静默跳过，绝不阻塞主流程。
     */
    async inAppFallback(ctx, orderId, event, text) {
        var _a, _b;
        let orderCode;
        let customerId;
        try {
            const order = await this.connection.getRepository(ctx, core_1.Order).findOne({
                where: { id: orderId },
                relations: ['customer'],
            });
            customerId = ((_a = order === null || order === void 0 ? void 0 : order.customer) === null || _a === void 0 ? void 0 : _a.id) == null ? undefined : Number(order.customer.id);
            if (!order || customerId == null)
                return;
            orderCode = order.code;
            await this.writeInApp(ctx, order.code, customerId, event, text, ctx.channel);
            core_1.Logger.info(`in-app notify ${event} sent for ${order.code}`, 'CampusNotify');
        }
        catch (e) {
            core_1.Logger.warn(`in-app notify ${event} for order ${orderId} failed: ${(_b = e === null || e === void 0 ? void 0 : e.message) !== null && _b !== void 0 ? _b : e}`, 'CampusNotify');
            // R2：站内信落库失败不阻塞主流程，但必须持久化重试（否则顾客永久收不到）
            void this.compensation.enqueueNotify({
                orderId: Number(orderId),
                channelId: ctx.channelId,
                customerId,
                orderCode,
                event,
                text,
            });
        }
    }
    /** 站内信写入（正常路径与补偿重试共用）；失败由调用方决定告警/入队 */
    async writeInApp(ctx, orderCode, customerId, event, text, channel) {
        const title = event === 'arrivedHandover' ? '订单已到校园交接点' : '配送方式调整';
        const body = event === 'arrivedHandover'
            ? `订单 ${orderCode} 已到达${text || '校园交接点'}，正在安排校内接力配送。`
            : `订单 ${orderCode} ${text || '配送方式调整'}，配送时效可能略有延迟，请留意后续通知。`;
        const channelRef = channel ? [channel] : [];
        const msgRepo = this.connection.getRepository(ctx, 'Message');
        const deliveryRepo = this.connection.getRepository(ctx, 'MessageDelivery');
        const message = await msgRepo.save(msgRepo.create({
            title,
            body,
            deliveryChannel: 'inapp',
            audienceType: 'all',
            status: 'sent',
            totalTarget: 1,
            totalSent: 1,
            sentAt: new Date(),
            channels: channelRef,
        }));
        await deliveryRepo.save(deliveryRepo.create({
            messageId: message.id,
            customerId,
            deliveryStatus: 'sent',
            channels: channelRef,
        }));
    }
    /** 补偿任务重放：用平台上下文重做一次站内信写入（渠道取自任务记录，保证与原消息一致） */
    async retryInApp(orderId, channelId, event, text) {
        var _a, _b;
        const pc = await this.platformCtx();
        const order = await this.connection.getRepository(pc, core_1.Order).findOne({
            where: { id: orderId },
            relations: ['customer'],
        });
        const customerId = ((_a = order === null || order === void 0 ? void 0 : order.customer) === null || _a === void 0 ? void 0 : _a.id) == null ? undefined : Number(order.customer.id);
        // 订单/顾客已不存在：视为已无法补偿，返回即让任务标记 done，避免无限重试
        if (!order || customerId == null)
            return;
        const channel = (_b = (await this.connection
            .getRepository(pc, core_1.Channel)
            .findOne({ where: { id: channelId } }))) !== null && _b !== void 0 ? _b : undefined;
        await this.writeInApp(pc, order.code, customerId, event, text, channel);
        core_1.Logger.info(`in-app notify ${event} retried for ${order.code}`, 'CampusNotify');
    }
    /** 短信兜底：公众号模板消息不可用（未配模板/无 ssoId/发送失败）时补发一条短信；未配网关静默跳过 */
    async smsFallback(ctx, orderId, event, text) {
        var _a, _b;
        if (!this.sms.configured)
            return;
        try {
            const order = await this.connection.getRepository(ctx, core_1.Order).findOne({
                where: { id: orderId },
                relations: ['customer'],
            });
            const phone = (_a = order === null || order === void 0 ? void 0 : order.customer) === null || _a === void 0 ? void 0 : _a.phoneNumber;
            if (!order || !phone)
                return;
            const extra = text ? `，${text}` : '';
            const content = `【校园外卖】${SMS_EVENT_LABEL[event]}：订单 ${order.code}${extra}，详情请打开小程序查看。`;
            const ok = await this.sms.send(phone, content.slice(0, 120));
            if (ok)
                core_1.Logger.info(`sms fallback sent for ${order.code} (${event})`, 'CampusNotify');
        }
        catch (e) {
            core_1.Logger.warn(`sms fallback failed for order ${orderId} (${event}): ${(_b = e === null || e === void 0 ? void 0 : e.message) !== null && _b !== void 0 ? _b : e}`, 'CampusNotify');
        }
    }
    /** 单次发送（10s 超时）；非 2xx 或响应体异常抛错由上层重试 */
    async sendOnce(baseUrl, payload) {
        var _a, _b;
        const res = await fetch(`${baseUrl.replace(/\/$/, '')}/v1/msg/template-send`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: payload,
            signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
        });
        const body = (await res.json().catch(() => null));
        if (!res.ok) {
            throw new Error(`SSO api ${res.status}: ${(_b = (_a = body === null || body === void 0 ? void 0 : body.error) !== null && _a !== void 0 ? _a : body === null || body === void 0 ? void 0 : body.error_description) !== null && _b !== void 0 ? _b : 'unknown'}`);
        }
        return body;
    }
};
exports.CampusNotifyService = CampusNotifyService;
exports.CampusNotifyService = CampusNotifyService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [core_1.TransactionalConnection,
        campus_config_service_1.CampusConfigService,
        campus_sms_service_1.CampusSmsService,
        compensation_task_service_1.CompensationTaskService,
        core_1.RequestContextService])
], CampusNotifyService);
//# sourceMappingURL=campus-notify.service.js.map