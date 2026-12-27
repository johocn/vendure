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
exports.PaymentProfileShopResolver = void 0;
const graphql_1 = require("@nestjs/graphql");
const core_1 = require("@vendure/core");
const payment_profile_service_1 = require("./payment-profile.service");
let PaymentProfileShopResolver = class PaymentProfileShopResolver {
    constructor(service) {
        this.service = service;
    }
    async eligiblePaymentMethodsByProfile(ctx, profileIds) {
        profileIds = await this.service.resolveEffectiveProfileIds(ctx, profileIds);
        const intersected = await this.service.getIntersectedPaymentMethods(ctx, profileIds);
        if (intersected.length === 0)
            return [];
        return this.service.findPaymentMethodsByIds(ctx, intersected.map(m => m.id));
    }
    async eligibleInstallmentOptions(ctx, profileIds) {
        profileIds = await this.service.resolveEffectiveProfileIds(ctx, profileIds);
        return this.service.getIntersectedInstallmentOptions(ctx, profileIds);
    }
    async checkPaymentProfileCompatibility(ctx, profileIds) {
        profileIds = await this.service.resolveEffectiveProfileIds(ctx, profileIds);
        const methods = await this.service.getIntersectedPaymentMethods(ctx, profileIds);
        return {
            compatible: methods.length > 0,
            intersectedCount: methods.length,
        };
    }
    async eligiblePaymentMethodsWithConfig(ctx, profileIds) {
        profileIds = await this.service.resolveEffectiveProfileIds(ctx, profileIds);
        const intersected = await this.service.getIntersectedPaymentMethods(ctx, profileIds);
        if (intersected.length === 0)
            return [];
        const configs = new Map();
        for (const pid of profileIds) {
            const rows = await this.service.getMethodConfigsByProfile(ctx, pid);
            for (const r of rows)
                configs.set(r.paymentMethodId, r);
        }
        const full = await this.service.findPaymentMethodsByIds(ctx, intersected.map(m => m.id));
        return full.map((m) => {
            var _a, _b, _c, _d, _e;
            const cfg = configs.get(m.id);
            const options = (cfg === null || cfg === void 0 ? void 0 : cfg.mode) === 'installment' ? (_a = cfg.options) !== null && _a !== void 0 ? _a : null : null;
            return { id: m.id, code: m.code, mode: (_b = cfg === null || cfg === void 0 ? void 0 : cfg.mode) !== null && _b !== void 0 ? _b : 'installment', options, name: (_e = (_d = (_c = m.translations) === null || _c === void 0 ? void 0 : _c[0]) === null || _d === void 0 ? void 0 : _d.name) !== null && _e !== void 0 ? _e : m.code };
        });
    }
    async resolvePaymentMethodsForChannel(ctx) {
        // 规则见 docs/projects/vendure/12-payment-rules.md：
        // 租户启用中的本店支付档案并集；无任何本店档案时回落全局微信支付档案。
        return this.service.resolveEffectivePaymentMethods(ctx);
    }
};
exports.PaymentProfileShopResolver = PaymentProfileShopResolver;
__decorate([
    (0, graphql_1.Query)(),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)('profileIds')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext, Array]),
    __metadata("design:returntype", Promise)
], PaymentProfileShopResolver.prototype, "eligiblePaymentMethodsByProfile", null);
__decorate([
    (0, graphql_1.Query)(),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)('profileIds')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext, Array]),
    __metadata("design:returntype", Promise)
], PaymentProfileShopResolver.prototype, "eligibleInstallmentOptions", null);
__decorate([
    (0, graphql_1.Query)(),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)('profileIds')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext, Array]),
    __metadata("design:returntype", Promise)
], PaymentProfileShopResolver.prototype, "checkPaymentProfileCompatibility", null);
__decorate([
    (0, graphql_1.Query)(),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)('profileIds')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext, Array]),
    __metadata("design:returntype", Promise)
], PaymentProfileShopResolver.prototype, "eligiblePaymentMethodsWithConfig", null);
__decorate([
    (0, graphql_1.Query)(),
    __param(0, (0, core_1.Ctx)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext]),
    __metadata("design:returntype", Promise)
], PaymentProfileShopResolver.prototype, "resolvePaymentMethodsForChannel", null);
exports.PaymentProfileShopResolver = PaymentProfileShopResolver = __decorate([
    (0, graphql_1.Resolver)(),
    __metadata("design:paramtypes", [payment_profile_service_1.PaymentProfileService])
], PaymentProfileShopResolver);
//# sourceMappingURL=payment-profile-shop.resolver.js.map