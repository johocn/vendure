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
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.SubscribeMessageService = void 0;
const crypto_1 = require("crypto");
const common_1 = require("@nestjs/common");
const typeorm_1 = require("typeorm");
const core_1 = require("@vendure/core");
const constants_1 = require("./constants");
const subscribe_message_log_entity_1 = require("./subscribe-message-log.entity");
const wechat_subscribe_scene_entity_1 = require("./wechat-subscribe-scene.entity");
let SubscribeMessageService = class SubscribeMessageService {
    constructor(connection, customerService, listQueryBuilder, provider, options) {
        this.connection = connection;
        this.customerService = customerService;
        this.listQueryBuilder = listQueryBuilder;
        this.provider = provider;
        this.options = options;
    }
    // ===== 业务入口 =====
    async sendOrderPaidMessage(ctx, order) {
        const templateId = this.getChannelTemplateId(ctx, 'orderPaidTemplateId');
        if (!templateId) {
            core_1.Logger.debug(`Channel ${ctx.channelId} has no orderPaidTemplateId, skip`, constants_1.loggerCtx);
            return;
        }
        const data = {
            content: {
                value: `您的订单${order.code}已支付成功，实付金额${this.formatMoney(order.total, ctx)}。`,
            },
        };
        await this.dispatchForOrder(ctx, order, templateId, data);
    }
    async sendOrderShippedMessage(ctx, order, fulfillment) {
        const templateId = this.getChannelTemplateId(ctx, 'orderShippedTemplateId');
        if (!templateId) {
            core_1.Logger.debug(`Channel ${ctx.channelId} has no orderShippedTemplateId, skip`, constants_1.loggerCtx);
            return;
        }
        const f = fulfillment !== null && fulfillment !== void 0 ? fulfillment : (await this.getLatestFulfillment(ctx, order));
        const data = {
            content: {
                value: `您的订单${order.code}已发货，${(f === null || f === void 0 ? void 0 : f.method) || '物流'}，运单号${(f === null || f === void 0 ? void 0 : f.trackingCode) || '暂无'}。`,
            },
        };
        await this.dispatchForOrder(ctx, order, templateId, data);
    }
    async sendOrderDeliveredMessage(ctx, order) {
        const templateId = this.getChannelTemplateId(ctx, 'orderDeliveredTemplateId');
        if (!templateId) {
            core_1.Logger.debug(`Channel ${ctx.channelId} has no orderDeliveredTemplateId, skip`, constants_1.loggerCtx);
            return;
        }
        const data = {
            content: { value: `您的订单${order.code}已签收，感谢您的购买。` },
        };
        await this.dispatchForOrder(ctx, order, templateId, data);
    }
    async sendOrderRefundedMessage(ctx, order, refund) {
        const templateId = this.getChannelTemplateId(ctx, 'orderRefundedTemplateId');
        if (!templateId) {
            core_1.Logger.debug(`Channel ${ctx.channelId} has no orderRefundedTemplateId, skip`, constants_1.loggerCtx);
            return;
        }
        const data = {
            content: { value: `您的订单${order.code}退款${this.formatMoney(refund.total, ctx)}已处理。` },
        };
        await this.dispatchForOrder(ctx, order, templateId, data);
    }
    async sendCustomMessage(ctx, customerId, templateId, data, page) {
        const openid = await this.getOpenidByCustomer(ctx, customerId);
        if (!openid) {
            core_1.Logger.warn(`Customer ${customerId} has no wechat openid, skip`, constants_1.loggerCtx);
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
    async sendRiderLocationMessage(ctx, order) {
        var _a;
        const templateId = this.getRiderLocationTemplateId(ctx);
        if (!templateId) {
            core_1.Logger.debug(`Channel ${ctx.channelId} has no riderLocationTemplateId, skip`, constants_1.loggerCtx);
            return 'no_template';
        }
        if (!order.customerId) {
            core_1.Logger.debug(`Order ${order.code} has no customer, skip rider location message`, constants_1.loggerCtx);
            return 'no_customer';
        }
        const keys = this.resolveRiderLocationFieldKeys(ctx);
        const time = this.formatTimeNow();
        // 服务号订阅模板默认只有一个 content 字段（实测 n3s36... 即 {{content.DATA}}）；
        // 若运营配了两个字段则按「配送状态 + 时间」分别填充。
        const data = {};
        if (keys.length <= 1) {
            data[(_a = keys[0]) !== null && _a !== void 0 ? _a : 'content'] = {
                value: `骑手正在配送（${time} 更新），点击查看实时位置`,
            };
        }
        else {
            data[keys[0]] = { value: '骑手正在配送，点击查看位置' };
            data[keys[1]] = { value: this.formatDateTimeNow() };
        }
        return this.dispatchToCustomer(ctx, Number(order.customerId), order.code, templateId, data, this.resolveRiderLocationUrl(ctx, order.code));
    }
    // ===== 一次性订阅授权 =====
    /**
     * 生成一次性订阅授权链接并落库 pending 记录。
     * 微信 scene 仅允许 0-10000 整型，且同用户同 scene 多次授权不累积下发权限，
     * 故为每次授权分配该用户当前未占用的 scene；回调匹配使用 reserved 随机串。
     */
    async createAuthUrl(ctx, redirectUrl, purpose) {
        const customer = await this.getActiveCustomer(ctx);
        if (!customer) {
            throw new core_1.ForbiddenError();
        }
        const isRiderLocation = purpose === 'riderLocation';
        const templateId = isRiderLocation
            ? this.getRiderLocationTemplateId(ctx)
            : this.getOneTimeTemplateId(ctx);
        if (!templateId) {
            throw new core_1.UserInputError(isRiderLocation
                ? '当前店铺未配置骑手位置提醒模板'
                : '当前店铺未配置一次性订阅消息模板');
        }
        const appId = this.readWechatAppId(ctx);
        if (!appId) {
            throw new core_1.UserInputError('当前店铺未配置微信服务号 AppID');
        }
        const scene = await this.allocateScene(ctx, Number(customer.id));
        const reserved = (0, crypto_1.randomBytes)(16).toString('hex');
        const record = new wechat_subscribe_scene_entity_1.WechatSubscribeScene({
            customerId: Number(customer.id),
            scene,
            reserved,
            templateId,
            status: 'pending',
            channelId: Number(ctx.channelId),
        });
        await this.connection.getRepository(ctx, wechat_subscribe_scene_entity_1.WechatSubscribeScene).save(record);
        const redirect = this.normalizeRedirectUrl(ctx, redirectUrl);
        const url = 'https://mp.weixin.qq.com/mp/subscribemsg' +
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
    async confirmAuth(ctx, input) {
        var _a;
        if (!(input === null || input === void 0 ? void 0 : input.reserved))
            return false;
        const repo = this.connection.getRepository(ctx, wechat_subscribe_scene_entity_1.WechatSubscribeScene);
        const record = await repo.findOne({ where: { reserved: input.reserved } });
        if (!record)
            return false;
        // 已确认/已使用的记录重复回跳：保持原结果，不重复覆盖
        if (record.status === 'authorized' || record.status === 'used') {
            return record.action === 'confirm';
        }
        if (record.status === 'cancelled')
            return false;
        const action = String(input.action || '').toLowerCase();
        if (action !== 'confirm') {
            record.status = 'cancelled';
            record.action = action || 'cancel';
            record.openid = (_a = input.openid) !== null && _a !== void 0 ? _a : null;
            await repo.save(record);
            return false;
        }
        if (!input.openid)
            return false;
        if (input.templateId && input.templateId !== record.templateId)
            return false;
        if (input.scene != null && Number(input.scene) !== record.scene)
            return false;
        record.status = 'authorized';
        record.action = 'confirm';
        record.openid = input.openid;
        record.authorizedAt = new Date();
        await repo.save(record);
        return true;
    }
    // ===== Admin 查询 =====
    async getSendLogs(ctx, options) {
        return this.listQueryBuilder
            .build(subscribe_message_log_entity_1.SubscribeMessageLog, options, {
            ctx,
            relations: ['channels'],
            channelId: ctx.channelId,
        })
            .getManyAndCount()
            .then(([items, totalItems]) => ({ items, totalItems }));
    }
    // ===== 内部实现 =====
    async dispatchForOrder(ctx, order, templateId, data) {
        const customer = order.customer;
        if (!customer) {
            core_1.Logger.debug(`Order ${order.code} has no customer, skip subscribe message`, constants_1.loggerCtx);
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
    async dispatchToCustomer(ctx, customerId, orderCode, templateId, data, pageOverride) {
        var _a, _b;
        // 一次性订阅：必须使用用户已授权且未消费的 scene；没有授权则不下发。
        const scene = await this.findAuthorizedScene(ctx, customerId, templateId);
        if (!(scene === null || scene === void 0 ? void 0 : scene.openid)) {
            core_1.Logger.debug(`Customer ${customerId} of order ${orderCode} has no authorized subscribe scene, skip`, constants_1.loggerCtx);
            return 'no_quota';
        }
        try {
            const log = await this.sendAndLog(ctx, customerId, scene.openid, scene.templateId || templateId, data, pageOverride !== null && pageOverride !== void 0 ? pageOverride : this.resolveOrderUrl(ctx, orderCode), scene.scene);
            if (log.status === 'sent') {
                await this.finishScene(ctx, scene.id, 'used');
                return 'sent';
            }
            await this.finishScene(ctx, scene.id, 'failed', log.errorMsg);
            return 'failed';
        }
        catch (e) {
            await this.finishScene(ctx, scene.id, 'failed', (_a = e === null || e === void 0 ? void 0 : e.message) !== null && _a !== void 0 ? _a : String(e)).catch(() => undefined);
            core_1.Logger.error(`Failed to send subscribe message for order ${orderCode}: ${(_b = e === null || e === void 0 ? void 0 : e.message) !== null && _b !== void 0 ? _b : e}`, constants_1.loggerCtx);
            return 'failed';
        }
    }
    async sendAndLog(ctx, customerId, openid, templateId, data, page, scene) {
        var _a, _b;
        const miniprogramState = this.resolveMiniprogramState(ctx);
        const log = new subscribe_message_log_entity_1.SubscribeMessageLog({
            customerId,
            openid,
            templateId,
            data,
            status: 'pending',
            page: page !== null && page !== void 0 ? page : null,
            miniprogramState: miniprogramState !== null && miniprogramState !== void 0 ? miniprogramState : null,
        });
        log.channels = [ctx.channel];
        await this.connection.getRepository(ctx, subscribe_message_log_entity_1.SubscribeMessageLog).save(log);
        const input = {
            openid,
            templateId,
            data,
            page: page !== null && page !== void 0 ? page : undefined,
            miniprogramState: miniprogramState !== null && miniprogramState !== void 0 ? miniprogramState : undefined,
            scene,
        };
        const result = await this.provider.sendSubscribeMessage(ctx, input);
        log.status = result.success ? 'sent' : 'failed';
        log.msgId = (_a = result.msgId) !== null && _a !== void 0 ? _a : null;
        log.errorMsg = (_b = result.error) !== null && _b !== void 0 ? _b : null;
        log.sentAt = result.success ? new Date() : undefined;
        await this.connection.getRepository(ctx, subscribe_message_log_entity_1.SubscribeMessageLog).save(log);
        if (!result.success) {
            core_1.Logger.warn(`Subscribe message to customer ${customerId} (template ${templateId}) failed: ${result.error}`, constants_1.loggerCtx);
        }
        else {
            core_1.Logger.info(`Subscribe message sent to customer ${customerId} (msgid=${result.msgId})`, constants_1.loggerCtx);
        }
        return log;
    }
    async getLatestFulfillment(ctx, order) {
        return this.connection
            .getRepository(ctx, core_1.Fulfillment)
            .createQueryBuilder('f')
            .innerJoin('f.orders', 'order', 'order.id = :orderId', { orderId: order.id })
            .orderBy('f.createdAt', 'DESC')
            .getOne();
    }
    async getOpenidByCustomer(ctx, customerId) {
        const customer = await this.connection
            .getEntityOrThrow(ctx, core_1.Customer, customerId)
            .catch(() => null);
        if (!customer)
            return null;
        return this.readCustomerOpenid(customer);
    }
    readCustomerOpenid(customer) {
        var _a;
        const cf = (_a = customer === null || customer === void 0 ? void 0 : customer.customFields) !== null && _a !== void 0 ? _a : {};
        // 服务号模板消息使用公众号 openid；小程序 openid 仅作兜底
        return cf.wechatOpenid || cf.wechatMiniOpenid || null;
    }
    async getActiveCustomer(ctx) {
        var _a;
        if (!ctx.activeUserId)
            return null;
        return (_a = (await this.customerService.findOneByUserId(ctx, ctx.activeUserId))) !== null && _a !== void 0 ? _a : null;
    }
    /**
     * 一次性订阅模板 ID：优先使用独立字段，兼容已把模板 ID 写入四类订单事件字段的渠道。
     */
    getOneTimeTemplateId(ctx) {
        var _a, _b;
        const cf = (_b = (_a = ctx.channel) === null || _a === void 0 ? void 0 : _a.customFields) !== null && _b !== void 0 ? _b : {};
        return (cf.subscribeMessageTemplateId ||
            cf.orderPaidTemplateId ||
            cf.orderShippedTemplateId ||
            cf.orderDeliveredTemplateId ||
            cf.orderRefundedTemplateId ||
            null);
    }
    /** 公众号 AppID（不加密；appSecret 由 Provider 自行解密） */
    readWechatAppId(ctx) {
        var _a, _b, _c, _d, _e;
        const overridesJson = (_c = (_b = (_a = ctx.channel) === null || _a === void 0 ? void 0 : _a.customFields) === null || _b === void 0 ? void 0 : _b.authConfig) === null || _c === void 0 ? void 0 : _c.overridesJson;
        if (!overridesJson)
            return null;
        try {
            return ((_e = (_d = JSON.parse(overridesJson)) === null || _d === void 0 ? void 0 : _d.wechat) === null || _e === void 0 ? void 0 : _e.appId) || null;
        }
        catch (_f) {
            return null;
        }
    }
    /** 为该用户分配一个未被 pending/authorized 记录占用的 0-10000 场景值 */
    async allocateScene(ctx, customerId) {
        const rows = await this.connection.getRepository(ctx, wechat_subscribe_scene_entity_1.WechatSubscribeScene).find({
            where: { customerId, status: (0, typeorm_1.In)(['pending', 'authorized']) },
            select: ['scene'],
        });
        const used = new Set(rows.map(r => r.scene));
        for (let i = 0; i < 50; i++) {
            const candidate = 1 + Math.floor(Math.random() * 10000);
            if (!used.has(candidate))
                return candidate;
        }
        for (let i = 1; i <= 10000; i++) {
            if (!used.has(i))
                return i;
        }
        throw new Error('订阅场景值已用尽');
    }
    /**
     * 回跳地址只允许与服务当前请求同域，避免开放重定向；
     * 同域时保留前端传入的 hash 路由（含 ?tenant=），否则回退到默认回调页。
     */
    normalizeRedirectUrl(ctx, input) {
        var _a, _b;
        const req = ctx.req;
        const protoHeader = (_a = req === null || req === void 0 ? void 0 : req.headers) === null || _a === void 0 ? void 0 : _a['x-forwarded-proto'];
        const protocol = (Array.isArray(protoHeader) ? protoHeader[0] : protoHeader) || 'https';
        const host = ((_b = req === null || req === void 0 ? void 0 : req.headers) === null || _b === void 0 ? void 0 : _b.host) || 'www.lindabang.cn';
        const fallback = `${protocol}://${host}/#/pkg-user/pages/subscribe-callback`;
        if (!input)
            return fallback;
        try {
            const parsed = new URL(input);
            if (!/^https?:$/.test(parsed.protocol))
                return fallback;
            if (parsed.host !== host)
                return fallback;
            return parsed.toString();
        }
        catch (_c) {
            return fallback;
        }
    }
    /**
     * 取该客户最早一条已授权且未消费的 scene。
     * 不按 channelId 过滤：24 个租户共用同一服务号 AppID，授权对所有渠道有效；
     * 归属仍由 customerId 约束，不会跨用户串号。
     */
    async findAuthorizedScene(ctx, customerId, templateId) {
        return this.connection.getRepository(ctx, wechat_subscribe_scene_entity_1.WechatSubscribeScene).findOne({
            where: Object.assign({ customerId, status: 'authorized' }, (templateId ? { templateId } : {})),
            order: { createdAt: 'ASC' },
        });
    }
    async finishScene(ctx, id, status, errorMsg) {
        await this.connection.getRepository(ctx, wechat_subscribe_scene_entity_1.WechatSubscribeScene).update(id, {
            status,
            usedAt: status === 'used' ? new Date() : undefined,
            errorMsg: errorMsg !== null && errorMsg !== void 0 ? errorMsg : null,
        });
    }
    /** 订阅消息跳转链接：一次性订阅接口只支持完整 URL（公众号图文/网页） */
    resolveOrderUrl(ctx, orderCode) {
        var _a, _b;
        const pagePath = `/#/pkg-order/pages/order-detail?code=${encodeURIComponent(orderCode)}`;
        // 优先用事件请求的 host（C 端接口与站点同域，天然区分租户域名）
        const req = ctx.req;
        const host = (_a = req === null || req === void 0 ? void 0 : req.headers) === null || _a === void 0 ? void 0 : _a.host;
        if (host) {
            const protoHeader = (_b = req === null || req === void 0 ? void 0 : req.headers) === null || _b === void 0 ? void 0 : _b['x-forwarded-proto'];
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
    getChannelTemplateId(ctx, field) {
        var _a, _b, _c;
        const cf = (_b = (_a = ctx.channel) === null || _a === void 0 ? void 0 : _a.customFields) !== null && _b !== void 0 ? _b : {};
        return (_c = cf[field]) !== null && _c !== void 0 ? _c : null;
    }
    /** 骑手位置提醒模板 ID（独立字段，不回落到订单事件模板，避免字段名不匹配） */
    getRiderLocationTemplateId(ctx) {
        return this.getChannelTemplateId(ctx, 'riderLocationTemplateId');
    }
    /**
     * 骑手位置提醒的跳转地址。
     * 外卖 H5 挂在站点子路径（如 /waimai/），与订单事件消息的站点根路径不同，
     * 因此用渠道字段单独配置，{code} 替换为订单号；未配置时回落到订单详情地址。
     */
    resolveRiderLocationUrl(ctx, orderCode) {
        const template = this.getChannelTemplateId(ctx, 'riderLocationUrlTemplate');
        const code = encodeURIComponent(orderCode);
        if (template)
            return template.split('{code}').join(code);
        return this.resolveOrderUrl(ctx, orderCode);
    }
    /**
     * 骑手位置模板字段名：逗号分隔。服务号「订阅模板消息」只有一个 content 字段，
     * 因此默认 ['content']；模板字段不同（如 thing1,time2）时由运营在渠道上改配，无需改代码。
     */
    resolveRiderLocationFieldKeys(ctx) {
        var _a, _b;
        const raw = (_b = (_a = ctx.channel) === null || _a === void 0 ? void 0 : _a.customFields) === null || _b === void 0 ? void 0 : _b.riderLocationFieldKeys;
        const keys = String(raw !== null && raw !== void 0 ? raw : '')
            .split(',')
            .map(k => k.trim())
            .filter(Boolean);
        return keys.length ? keys : ['content'];
    }
    resolvePage(ctx) {
        var _a, _b, _c, _d;
        const cf = (_b = (_a = ctx.channel) === null || _a === void 0 ? void 0 : _a.customFields) !== null && _b !== void 0 ? _b : {};
        return (_d = (_c = cf.subscribeMessagePage) !== null && _c !== void 0 ? _c : this.options.defaultPage) !== null && _d !== void 0 ? _d : undefined;
    }
    resolveMiniprogramState(ctx) {
        var _a, _b, _c, _d;
        const cf = (_b = (_a = ctx.channel) === null || _a === void 0 ? void 0 : _a.customFields) !== null && _b !== void 0 ? _b : {};
        return ((_d = (_c = cf.subscribeMessageMiniprogramState) !== null && _c !== void 0 ? _c : this.options.defaultMiniprogramState) !== null && _d !== void 0 ? _d : 'formal');
    }
    formatMoney(amount, ctx) {
        var _a;
        const value = (amount !== null && amount !== void 0 ? amount : 0) / 100;
        const currency = (_a = ctx.currencyCode) !== null && _a !== void 0 ? _a : 'CNY';
        const symbol = currency === 'CNY' ? '¥' : '';
        return `${symbol}${value.toFixed(2)}`;
    }
    formatDate(date) {
        const pad = (n) => String(n).padStart(2, '0');
        return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
    }
    /** 微信 time 类型字段：YYYY-MM-DD HH:mm（不带秒） */
    formatDateTimeNow() {
        const pad = (n) => String(n).padStart(2, '0');
        const now = new Date();
        return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
    }
    /** 内容里的时间戳：HH:mm */
    formatTimeNow() {
        const pad = (n) => String(n).padStart(2, '0');
        const now = new Date();
        return `${pad(now.getHours())}:${pad(now.getMinutes())}`;
    }
};
exports.SubscribeMessageService = SubscribeMessageService;
exports.SubscribeMessageService = SubscribeMessageService = __decorate([
    (0, common_1.Injectable)(),
    __param(3, (0, common_1.Inject)(constants_1.WECHAT_MESSAGE_PROVIDER)),
    __param(4, (0, common_1.Inject)(constants_1.SUBSCRIBE_MESSAGE_PLUGIN_OPTIONS)),
    __metadata("design:paramtypes", [core_1.TransactionalConnection,
        core_1.CustomerService,
        core_1.ListQueryBuilder, Object, Object])
], SubscribeMessageService);
//# sourceMappingURL=subscribe-message.service.js.map