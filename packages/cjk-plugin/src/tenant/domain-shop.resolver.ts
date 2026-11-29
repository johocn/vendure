import { Allow, Ctx, Permission, RequestContext } from '@vendure/core';
import { Query, Resolver, Args } from '@nestjs/graphql';
import { DomainResolverService, DomainResolveResult, ChannelResolveResult, ShopChannelEntry, ShopDiscoveryResult, ShopHotProduct, ShopTopProduct } from './domain-resolver.service';

@Resolver()
export class DomainShopResolver {
    constructor(private domainResolverService: DomainResolverService) {}

    @Query()
    @Allow(Permission.Public)
    async resolveChannelByDomain(
        @Ctx() ctx: RequestContext,
        @Args('host') host: string,
    ): Promise<DomainResolveResult | null> {
        return this.domainResolverService.resolveByDomain(ctx, host);
    }

    @Query()
    @Allow(Permission.Public)
    async resolveChannelByCode(
        @Ctx() ctx: RequestContext,
        @Args('code') code: string,
    ): Promise<ChannelResolveResult | null> {
        return this.domainResolverService.resolveByCode(ctx, code);
    }

    /** 全部「可用店铺」列表（已停用渠道不返回）：多租户路由判定 + 店铺切换器的公开数据源。
     *  token 仅当前渠道有值，其余为 null（避免公开批量下发全部渠道 token）。 */
    @Query()
    @Allow(Permission.Public)
    async shopChannels(@Ctx() ctx: RequestContext): Promise<ShopChannelEntry[]> {
        return this.domainResolverService.listShopChannels(ctx);
    }

    /** 平台聚合首页的店铺发现：大类/细类/关键词/评分/价格区间筛选 + 分页。公开查询，口径同 shopChannels。 */
    @Query()
    @Allow(Permission.Public)
    async shopDiscovery(
        @Ctx() ctx: RequestContext,
        @Args('group') group?: string,
        @Args('industry') industry?: string,
        @Args('keyword') keyword?: string,
        @Args('sort') sort?: string,
        @Args('page') page?: number,
        @Args('pageSize') pageSize?: number,
        @Args('minRating') minRating?: number,
        @Args('priceMin') priceMin?: number,
        @Args('priceMax') priceMax?: number,
        @Args('lat') lat?: number,
        @Args('lng') lng?: number,
        @Args('onlyServiceable') onlyServiceable?: boolean,
        @Args('freeDelivery') freeDelivery?: boolean,
        @Args('maxMinOrder') maxMinOrder?: number,
        @Args('maxDeliveryMinutes') maxDeliveryMinutes?: number,
        @Args('hasPromo') hasPromo?: boolean,
    ): Promise<ShopDiscoveryResult> {
        return this.domainResolverService.discoverShopChannels(ctx, {
            group, industry, keyword, sort, page, pageSize, minRating, priceMin, priceMax,
            lat, lng, onlyServiceable, freeDelivery, maxMinOrder, maxDeliveryMinutes, hasPromo,
        });
    }

    /** 平台首页「今日热销」跨店商品流：按近 30 天销量降序，公开查询。 */
    @Query()
    @Allow(Permission.Public)
    async platformHotProducts(
        @Ctx() ctx: RequestContext,
        @Args('limit') limit?: number,
    ): Promise<ShopHotProduct[]> {
        return this.domainResolverService.listHotProducts(ctx, limit);
    }

    /** 店铺详情页「本店热销」：当前渠道自身商品，按近 30 天销量降序。 */
    @Query()
    @Allow(Permission.Public)
    async platformShopHotProducts(
        @Ctx() ctx: RequestContext,
        @Args('limit') limit?: number,
    ): Promise<ShopTopProduct[]> {
        return this.domainResolverService.listShopHotProducts(ctx, limit);
    }

    /** 店铺详情页「同城同类好店」：同一行业大类的其他官方店铺（带卡片推荐商品）。 */
    @Query()
    @Allow(Permission.Public)
    async similarShops(
        @Ctx() ctx: RequestContext,
        @Args('limit') limit?: number,
    ): Promise<ShopChannelEntry[]> {
        return this.domainResolverService.listSimilarShops(ctx, limit);
    }

    /** 平台站内商品搜索：按商品名跨店模糊匹配（仅官方店铺），结果页与店铺结果并列展示。 */
    @Query()
    @Allow(Permission.Public)
    async platformSearchProducts(
        @Ctx() ctx: RequestContext,
        @Args('keyword') keyword: string,
        @Args('group') group?: string,
        @Args('industry') industry?: string,
        @Args('limit') limit?: number,
    ): Promise<ShopHotProduct[]> {
        return this.domainResolverService.searchProducts(ctx, keyword, { group, industry, limit });
    }
}
