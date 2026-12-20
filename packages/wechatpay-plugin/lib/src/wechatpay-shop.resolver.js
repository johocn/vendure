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
exports.WechatpayShopResolver = void 0;
const graphql_1 = require("@nestjs/graphql");
const core_1 = require("@vendure/core");
const wechatpay_service_1 = require("./wechatpay.service");
let WechatpayShopResolver = class WechatpayShopResolver {
    constructor(wechatpayService, connection) {
        this.wechatpayService = wechatpayService;
        this.connection = connection;
    }
    wechatpayCreatePayment(ctx, input) {
        // 传 ctx：按当前请求渠道取该租户的商户凭证与回调地址
        return this.wechatpayService.createBarePayment(input, ctx);
    }
    /**
     * 顾客自助补退款：已取消订单若存在「微信已收款但未退」的情况（取消时回调还没到），
     * 顾客可在订单详情点「再次发起退款」。服务端用固定 out_refund_no（AUTO-订单号）幂等发起，
     * 重复点击不会重复退款（已受理则直接返回受理态）。
     */
    async wechatpayRequestOrderRefund(ctx, orderId) {
        var _a, _b;
        if (!ctx.activeUserId) {
            throw new core_1.UnauthorizedError();
        }
        const order = await this.connection.getRepository(ctx, core_1.Order).findOne({
            where: { id: orderId },
            relations: ['customer', 'customer.user', 'payments'],
        });
        if (!order) {
            throw new core_1.EntityNotFoundError('Order', orderId);
        }
        // 归属校验：order.customer 与 activeUser 之间只能经 customer.user 比对
        const ownerUserId = (_b = (_a = order.customer) === null || _a === void 0 ? void 0 : _a.user) === null || _b === void 0 ? void 0 : _b.id;
        if (ownerUserId == null || String(ownerUserId) !== String(ctx.activeUserId)) {
            throw new core_1.ForbiddenError();
        }
        if (order.state !== 'Cancelled') {
            throw new core_1.UserInputError('该订单未取消，无需发起退款');
        }
        return this.wechatpayService.refundCancelledOrder(ctx, order.code);
    }
};
exports.WechatpayShopResolver = WechatpayShopResolver;
__decorate([
    (0, graphql_1.Mutation)(),
    (0, core_1.Allow)(core_1.Permission.Authenticated),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)('input')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext, Object]),
    __metadata("design:returntype", Promise)
], WechatpayShopResolver.prototype, "wechatpayCreatePayment", null);
__decorate([
    (0, graphql_1.Mutation)(),
    (0, core_1.Allow)(core_1.Permission.Authenticated),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)('orderId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext, Object]),
    __metadata("design:returntype", Promise)
], WechatpayShopResolver.prototype, "wechatpayRequestOrderRefund", null);
exports.WechatpayShopResolver = WechatpayShopResolver = __decorate([
    (0, graphql_1.Resolver)(),
    __metadata("design:paramtypes", [wechatpay_service_1.WechatpayService,
        core_1.TransactionalConnection])
], WechatpayShopResolver);
//# sourceMappingURL=wechatpay-shop.resolver.js.map