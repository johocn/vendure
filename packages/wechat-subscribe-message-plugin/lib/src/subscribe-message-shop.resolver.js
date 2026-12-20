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
exports.SubscribeMessageShopResolver = void 0;
const graphql_1 = require("@nestjs/graphql");
const core_1 = require("@vendure/core");
const subscribe_message_service_1 = require("./subscribe-message.service");
/**
 * C 端一次性订阅消息授权入口。
 *
 * - 生成授权链接：必须登录，绑定当前 customer，写入一条 pending 授权记录；
 * - 授权回调确认：微信回跳后的页面调用，凭 reserved 随机串确认，允许匿名
 *   （回跳发生在整页刷新后，登录态可能尚未恢复；reserved 不可猜测，且只更新已存在记录）。
 */
let SubscribeMessageShopResolver = class SubscribeMessageShopResolver {
    constructor(subscribeMessageService) {
        this.subscribeMessageService = subscribeMessageService;
    }
    async createWechatSubscribeAuthUrl(ctx, redirectUrl, purpose) {
        return this.subscribeMessageService.createAuthUrl(ctx, redirectUrl, purpose);
    }
    async confirmWechatSubscribeAuth(ctx, input) {
        return this.subscribeMessageService.confirmAuth(ctx, input);
    }
};
exports.SubscribeMessageShopResolver = SubscribeMessageShopResolver;
__decorate([
    (0, graphql_1.Mutation)(),
    (0, core_1.Allow)(core_1.Permission.Authenticated),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)('redirectUrl', { nullable: true })),
    __param(2, (0, graphql_1.Args)('purpose', { nullable: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext, String, String]),
    __metadata("design:returntype", Promise)
], SubscribeMessageShopResolver.prototype, "createWechatSubscribeAuthUrl", null);
__decorate([
    (0, graphql_1.Mutation)(),
    (0, core_1.Allow)(core_1.Permission.Public),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)('input')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext, Object]),
    __metadata("design:returntype", Promise)
], SubscribeMessageShopResolver.prototype, "confirmWechatSubscribeAuth", null);
exports.SubscribeMessageShopResolver = SubscribeMessageShopResolver = __decorate([
    (0, graphql_1.Resolver)(),
    __metadata("design:paramtypes", [subscribe_message_service_1.SubscribeMessageService])
], SubscribeMessageShopResolver);
//# sourceMappingURL=subscribe-message-shop.resolver.js.map