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
exports.DomainShopResolver = void 0;
const core_1 = require("@vendure/core");
const graphql_1 = require("@nestjs/graphql");
const domain_resolver_service_1 = require("./domain-resolver.service");
let DomainShopResolver = class DomainShopResolver {
    constructor(domainResolverService) {
        this.domainResolverService = domainResolverService;
    }
    async resolveChannelByDomain(ctx, host) {
        return this.domainResolverService.resolveByDomain(ctx, host);
    }
    async resolveChannelByCode(ctx, code) {
        return this.domainResolverService.resolveByCode(ctx, code);
    }
    /** 全部「可用店铺」列表（已停用渠道不返回）：多租户路由判定 + 店铺切换器的公开数据源。
     *  token 仅当前渠道有值，其余为 null（避免公开批量下发全部渠道 token）。 */
    async shopChannels(ctx) {
        return this.domainResolverService.listShopChannels(ctx);
    }
    /** 平台聚合首页的店铺发现：大类/细类/关键词/评分/价格区间筛选 + 分页。公开查询，口径同 shopChannels。 */
    async shopDiscovery(ctx, group, industry, keyword, sort, page, pageSize, minRating, priceMin, priceMax, lat, lng, onlyServiceable, freeDelivery, maxMinOrder, maxDeliveryMinutes, hasPromo) {
        return this.domainResolverService.discoverShopChannels(ctx, {
            group, industry, keyword, sort, page, pageSize, minRating, priceMin, priceMax,
            lat, lng, onlyServiceable, freeDelivery, maxMinOrder, maxDeliveryMinutes, hasPromo,
        });
    }
    /** 平台首页「今日热销」跨店商品流：按近 30 天销量降序，公开查询。 */
    async platformHotProducts(ctx, limit) {
        return this.domainResolverService.listHotProducts(ctx, limit);
    }
    /** 店铺详情页「本店热销」：当前渠道自身商品，按近 30 天销量降序。 */
    async platformShopHotProducts(ctx, limit) {
        return this.domainResolverService.listShopHotProducts(ctx, limit);
    }
    /** 店铺详情页「同城同类好店」：同一行业大类的其他官方店铺（带卡片推荐商品）。 */
    async similarShops(ctx, limit) {
        return this.domainResolverService.listSimilarShops(ctx, limit);
    }
    /** 平台站内商品搜索：按商品名跨店模糊匹配（仅官方店铺），结果页与店铺结果并列展示。 */
    async platformSearchProducts(ctx, keyword, group, industry, limit) {
        return this.domainResolverService.searchProducts(ctx, keyword, { group, industry, limit });
    }
};
exports.DomainShopResolver = DomainShopResolver;
__decorate([
    (0, graphql_1.Query)(),
    (0, core_1.Allow)(core_1.Permission.Public),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)('host')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext, String]),
    __metadata("design:returntype", Promise)
], DomainShopResolver.prototype, "resolveChannelByDomain", null);
__decorate([
    (0, graphql_1.Query)(),
    (0, core_1.Allow)(core_1.Permission.Public),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)('code')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext, String]),
    __metadata("design:returntype", Promise)
], DomainShopResolver.prototype, "resolveChannelByCode", null);
__decorate([
    (0, graphql_1.Query)(),
    (0, core_1.Allow)(core_1.Permission.Public),
    __param(0, (0, core_1.Ctx)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext]),
    __metadata("design:returntype", Promise)
], DomainShopResolver.prototype, "shopChannels", null);
__decorate([
    (0, graphql_1.Query)(),
    (0, core_1.Allow)(core_1.Permission.Public),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)('group')),
    __param(2, (0, graphql_1.Args)('industry')),
    __param(3, (0, graphql_1.Args)('keyword')),
    __param(4, (0, graphql_1.Args)('sort')),
    __param(5, (0, graphql_1.Args)('page')),
    __param(6, (0, graphql_1.Args)('pageSize')),
    __param(7, (0, graphql_1.Args)('minRating')),
    __param(8, (0, graphql_1.Args)('priceMin')),
    __param(9, (0, graphql_1.Args)('priceMax')),
    __param(10, (0, graphql_1.Args)('lat')),
    __param(11, (0, graphql_1.Args)('lng')),
    __param(12, (0, graphql_1.Args)('onlyServiceable')),
    __param(13, (0, graphql_1.Args)('freeDelivery')),
    __param(14, (0, graphql_1.Args)('maxMinOrder')),
    __param(15, (0, graphql_1.Args)('maxDeliveryMinutes')),
    __param(16, (0, graphql_1.Args)('hasPromo')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext, String, String, String, String, Number, Number, Number, Number, Number, Number, Number, Boolean, Boolean, Number, Number, Boolean]),
    __metadata("design:returntype", Promise)
], DomainShopResolver.prototype, "shopDiscovery", null);
__decorate([
    (0, graphql_1.Query)(),
    (0, core_1.Allow)(core_1.Permission.Public),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)('limit')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext, Number]),
    __metadata("design:returntype", Promise)
], DomainShopResolver.prototype, "platformHotProducts", null);
__decorate([
    (0, graphql_1.Query)(),
    (0, core_1.Allow)(core_1.Permission.Public),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)('limit')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext, Number]),
    __metadata("design:returntype", Promise)
], DomainShopResolver.prototype, "platformShopHotProducts", null);
__decorate([
    (0, graphql_1.Query)(),
    (0, core_1.Allow)(core_1.Permission.Public),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)('limit')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext, Number]),
    __metadata("design:returntype", Promise)
], DomainShopResolver.prototype, "similarShops", null);
__decorate([
    (0, graphql_1.Query)(),
    (0, core_1.Allow)(core_1.Permission.Public),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)('keyword')),
    __param(2, (0, graphql_1.Args)('group')),
    __param(3, (0, graphql_1.Args)('industry')),
    __param(4, (0, graphql_1.Args)('limit')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext, String, String, String, Number]),
    __metadata("design:returntype", Promise)
], DomainShopResolver.prototype, "platformSearchProducts", null);
exports.DomainShopResolver = DomainShopResolver = __decorate([
    (0, graphql_1.Resolver)(),
    __metadata("design:paramtypes", [domain_resolver_service_1.DomainResolverService])
], DomainShopResolver);
//# sourceMappingURL=domain-shop.resolver.js.map