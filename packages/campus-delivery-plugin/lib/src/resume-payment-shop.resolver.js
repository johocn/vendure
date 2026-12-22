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
exports.ResumePaymentShopResolver = void 0;
const graphql_1 = require("@nestjs/graphql");
const core_1 = require("@vendure/core");
/**
 * 待付款订单续付（C 端）。
 *
 * Vendure 3 的 Shop API 不暴露「切换活跃订单」能力，而 addPaymentToOrder 只作用于 session.activeOrder，
 * 导致用户「下单后未支付成功」再无入口补付。这里补一个最小 mutation：
 * 校验订单归属 + 状态可支付后，把目标订单设为当前 session 的 activeOrder，
 * 前端随后照常调用 eligiblePaymentMethods / addPaymentToOrder 完成续付。
 */
let ResumePaymentShopResolver = class ResumePaymentShopResolver {
    constructor(sessionService, orderService) {
        this.sessionService = sessionService;
        this.orderService = orderService;
    }
    async campusResumePaymentOrder(ctx, orderId) {
        var _a;
        const order = await this.orderService.findOne(ctx, orderId);
        // 归属校验：订单必须属于当前登录客户，避免越权把他人的待付款单据设为活跃订单
        if (!order || !order.customer || !ctx.activeUserId || ((_a = order.customer.user) === null || _a === void 0 ? void 0 : _a.id) !== ctx.activeUserId) {
            throw new core_1.UserInputError('ORDER_NOT_FOUND');
        }
        if (order.state !== 'ArrangingPayment') {
            throw new core_1.UserInputError('ORDER_NOT_PAYABLE');
        }
        if (!ctx.session) {
            throw new core_1.UserInputError('SESSION_REQUIRED');
        }
        await this.sessionService.setActiveOrder(ctx, ctx.session, order);
        return order;
    }
    /**
     * 切换已授权订单（PaymentAuthorized）的支付方式（C 端）。
     *
     * 典型场景：微信 JSAPI 收银台取消后订单停在 PaymentAuthorized，用户改选货到付款。
     * Vendure 默认状态机没有 PaymentAuthorized → ArrangingPayment 回退边，
     * 直接 addPaymentToOrder 会被 canAddPaymentToOrder 拒绝。这里走合法路径：
     * 取消原 Authorized payment → PaymentAuthorized → Modifying → 用新方式 addPaymentToOrder
     * （默认支付流程在 Modifying 下可自动流转回 PaymentAuthorized/PaymentSettled）。
     * 整个切换包在事务里，任一步失败回滚，原支付方式保持不变。
     */
    async campusSwitchOrderPaymentMethod(ctx, orderId, method, metadata) {
        var _a, _b, _c, _d;
        const order = await this.orderService.findOne(ctx, orderId, [
            'customer',
            'customer.user',
            'payments',
            'fulfillments',
        ]);
        // 归属校验：只能切换自己的订单
        if (!order || !order.customer || !ctx.activeUserId || ((_a = order.customer.user) === null || _a === void 0 ? void 0 : _a.id) !== ctx.activeUserId) {
            throw new core_1.UserInputError('ORDER_NOT_FOUND');
        }
        if (order.state !== 'PaymentAuthorized') {
            throw new core_1.UserInputError('ORDER_NOT_SWITCHABLE');
        }
        // 已发货/已有履约的订单不允许改支付方式
        if (((_c = (_b = order.fulfillments) === null || _b === void 0 ? void 0 : _b.length) !== null && _c !== void 0 ? _c : 0) > 0) {
            throw new core_1.UserInputError('ORDER_ALREADY_FULFILLED');
        }
        const payments = (_d = order.payments) !== null && _d !== void 0 ? _d : [];
        // 已有已结算支付（真实已收款）不允许改支付方式
        if (payments.some(p => p.state === 'Settled')) {
            throw new core_1.UserInputError('ORDER_ALREADY_PAID');
        }
        const authorized = payments.filter(p => p.state === 'Authorized');
        if (authorized.length === 0) {
            throw new core_1.UserInputError('NO_AUTHORIZED_PAYMENT');
        }
        const eligible = await this.orderService.getEligiblePaymentMethods(ctx, order.id);
        if (!eligible.some(m => String(m.code) === String(method))) {
            throw new core_1.UserInputError('PAYMENT_METHOD_NOT_ELIGIBLE');
        }
        let parsedMetadata = {};
        if (metadata) {
            try {
                const parsed = JSON.parse(metadata);
                if (parsed && typeof parsed === 'object')
                    parsedMetadata = parsed;
            }
            catch (_e) {
                throw new core_1.UserInputError('INVALID_PAYMENT_METADATA');
            }
        }
        // 1. 取消原 Authorized 支付（如微信 JSAPI 预支付授权）
        for (const payment of authorized) {
            const cancelled = await this.orderService.cancelPayment(ctx, payment.id);
            if ((0, core_1.isGraphQlErrorResult)(cancelled)) {
                throw new core_1.UserInputError(cancelled.message || 'CANCEL_PAYMENT_FAILED');
            }
        }
        // 2. PaymentAuthorized → Modifying（合法回退边，允许重新加支付）
        const modified = await this.orderService.transitionToState(ctx, order.id, 'Modifying');
        if ((0, core_1.isGraphQlErrorResult)(modified)) {
            throw new core_1.UserInputError(modified.message || 'ORDER_SWITCH_FAILED');
        }
        // 3. 用新支付方式重新加支付（COD handler 直接返回 Authorized，订单自动回到 PaymentAuthorized）
        const switched = await this.orderService.addPaymentToOrder(ctx, order.id, {
            method,
            metadata: parsedMetadata,
        });
        if ((0, core_1.isGraphQlErrorResult)(switched)) {
            throw new core_1.UserInputError(switched.message || 'PAYMENT_SWITCH_FAILED');
        }
        return switched;
    }
};
exports.ResumePaymentShopResolver = ResumePaymentShopResolver;
__decorate([
    (0, graphql_1.Mutation)(),
    (0, core_1.Allow)(core_1.Permission.Owner),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)('orderId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext, String]),
    __metadata("design:returntype", Promise)
], ResumePaymentShopResolver.prototype, "campusResumePaymentOrder", null);
__decorate([
    (0, graphql_1.Mutation)(),
    (0, core_1.Allow)(core_1.Permission.Owner),
    (0, core_1.Transaction)(),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)('orderId')),
    __param(2, (0, graphql_1.Args)('method')),
    __param(3, (0, graphql_1.Args)('metadata', { nullable: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext, String, String, String]),
    __metadata("design:returntype", Promise)
], ResumePaymentShopResolver.prototype, "campusSwitchOrderPaymentMethod", null);
exports.ResumePaymentShopResolver = ResumePaymentShopResolver = __decorate([
    (0, graphql_1.Resolver)(),
    __metadata("design:paramtypes", [core_1.SessionService,
        core_1.OrderService])
], ResumePaymentShopResolver);
