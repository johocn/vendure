import { RequestContext } from '@vendure/core';
import { DomainResolverService, DomainResolveResult, ChannelResolveResult, ShopChannelEntry, ShopDiscoveryResult, ShopHotProduct, ShopTopProduct } from './domain-resolver.service';
export declare class DomainShopResolver {
    private domainResolverService;
    constructor(domainResolverService: DomainResolverService);
    resolveChannelByDomain(ctx: RequestContext, host: string): Promise<DomainResolveResult | null>;
    resolveChannelByCode(ctx: RequestContext, code: string): Promise<ChannelResolveResult | null>;
    /** 全部「可用店铺」列表（已停用渠道不返回）：多租户路由判定 + 店铺切换器的公开数据源。
     *  token 仅当前渠道有值，其余为 null（避免公开批量下发全部渠道 token）。 */
    shopChannels(ctx: RequestContext): Promise<ShopChannelEntry[]>;
    /** 平台聚合首页的店铺发现：大类/细类/关键词/评分/价格区间筛选 + 分页。公开查询，口径同 shopChannels。 */
    shopDiscovery(ctx: RequestContext, group?: string, industry?: string, keyword?: string, sort?: string, page?: number, pageSize?: number, minRating?: number, priceMin?: number, priceMax?: number, lat?: number, lng?: number, onlyServiceable?: boolean, freeDelivery?: boolean, maxMinOrder?: number, maxDeliveryMinutes?: number, hasPromo?: boolean): Promise<ShopDiscoveryResult>;
    /** 平台首页「今日热销」跨店商品流：按近 30 天销量降序，公开查询。 */
    platformHotProducts(ctx: RequestContext, limit?: number): Promise<ShopHotProduct[]>;
    /** 店铺详情页「本店热销」：当前渠道自身商品，按近 30 天销量降序。 */
    platformShopHotProducts(ctx: RequestContext, limit?: number): Promise<ShopTopProduct[]>;
    /** 店铺详情页「同城同类好店」：同一行业大类的其他官方店铺（带卡片推荐商品）。 */
    similarShops(ctx: RequestContext, limit?: number): Promise<ShopChannelEntry[]>;
    /** 平台站内商品搜索：按商品名跨店模糊匹配（仅官方店铺），结果页与店铺结果并列展示。 */
    platformSearchProducts(ctx: RequestContext, keyword: string, group?: string, industry?: string, limit?: number): Promise<ShopHotProduct[]>;
}
