import { Channel, ChannelService, RequestContext, TransactionalConnection } from '@vendure/core';
export interface DomainResolveResult {
    token: string;
    code: string;
}
export interface ChannelResolveResult {
    token: string;
    code: string;
    customFields: {
        shopName: string | null;
        shopLogo: string | null;
        billPayStoreImage: string | null;
        shopIntro: string | null;
        servicePhone: string | null;
        shopContent: string | null;
        displayTemplate: string | null;
        themeId: string | null;
        /** 首页顶部店铺切换开关（默认 false = 隐藏） */
        showTenantSwitch: boolean;
        /** 首页作品广场入口开关（默认 false = 隐藏） */
        showDiyGallery: boolean;
    };
}
/** 平台首页行业大类：food=餐饮外卖；leisure=休闲娱乐；life=生活服务；other=商超零售等 */
export type IndustryGroup = 'food' | 'leisure' | 'life' | 'other';
/** 行业细类归一到大类（纯函数，缺失/未知 → food 与 null 的餐饮默认口径一致） */
export declare function industryGroupOf(industryType: string | null | undefined): IndustryGroup;
/** 公开的「可用店铺」条目：供 C 端列出全部渠道（nshop / vshop 共用），
 *  是多租户路由运行时判定与店铺切换器的唯一数据源。
 *  token 仅对「当前已解析渠道」返回（其余为 null），避免一次公开请求批量泄露全部渠道 token。 */
export interface ShopChannelEntry {
    code: string;
    token: string | null;
    name: string | null;
    tenantNo: number | null;
    isOfficial: boolean;
    isDefault: boolean;
    /** 行业类型（catering=外卖）：C 端按行业分流，外卖租户只在 /waimai/ 展示 */
    industryType: string | null;
    /** 平台首页大类（派生自 industryType，前端无需重复映射） */
    industryGroup: IndustryGroup;
    /** 店铺 Logo（缺省 null，前端回退首字占位） */
    logo: string | null;
    /** 评分（暂无数据源 → null） */
    rating: number | null;
    /** 营业时间（如 09:00-21:00；未配置 → null） */
    businessHours: string | null;
    /** 定位（复用渠道 defaultLocation；未配置 → null） */
    geo: {
        lat: number;
        lng: number;
    } | null;
    /** 营业状态（当前可用渠道恒为 open；预留字段） */
    businessStatus: string | null;
    /** 起送/起售金额（暂无数据源 → null） */
    minPrice: number | null;
    /** 渠道 ID（GraphQL channelId） */
    channelId: number;
    /** 月售（近 30 天订单数；餐饮优先 waimaiMonthlySales） */
    monthlySales: number;
    /** 预计送达（分钟） */
    deliveryMinutes: number | null;
    /** 基础配送费（分） */
    deliveryFee: number | null;
    /** 免配送门槛（分） */
    freeShippingThreshold: number | null;
    /** 优惠文案 */
    promoText: string | null;
    /** 优惠标签（最多 3 个） */
    promoTags: string[];
    /** 当前是否营业（按 Asia/Shanghai 与营业时间判断） */
    openNow: boolean;
    /** 配送半径（米；null=不限） */
    serviceRadiusMeters: number | null;
    /** 与请求定位的距离（米；未传定位为 null） */
    distanceMeters: number | null;
    /** 是否在配送范围内（未传定位或半径未配置为 null） */
    serviceable: boolean | null;
    /** 平台首页店铺卡推荐商品（最多 10 个；无商品 → 空数组） */
    topProducts: ShopTopProduct[];
}
/** 平台首页店铺卡推荐商品（价格单位：分，与 shop-api 其它价格口径一致） */
export interface ShopTopProduct {
    id: string;
    name: string;
    /** 商品 slug（站内详情页路由参数） */
    slug: string;
    /** 主图绝对地址（featuredAsset 优先，回退首个商品图；无图 → null） */
    image: string | null;
    price: number;
    /** 近 30 天销量（按渠道统计，排除取消单） */
    sales: number;
}
/** 平台首页「今日热销」跨店商品（按销量降序，带所属店铺信息） */
export interface ShopHotProduct extends ShopTopProduct {
    shopCode: string;
    shopName: string;
}
/** 平台首页店铺发现结果（服务端分页，保证大数据量与多端一致） */
export interface ShopDiscoveryResult {
    items: ShopChannelEntry[];
    totalItems: number;
    page: number;
    pageSize: number;
}
/**
 * 按请求 Host 解析渠道（多租户路由/回调共用）。
 *
 * 使用 emptyCtx 跨 channel 查询，避免公共请求 ctx 的潜在 channel 过滤
 * （与 group-buy-plugin / distribution-plugin 的既定模式一致）。
 * 返回完整 Channel 实体，调用方可直接用于构造 RequestContext。
 */
export declare function findChannelByDomain(channelService: ChannelService, host: string): Promise<Channel | undefined>;
export declare function resolveChannelByDomain(channelService: ChannelService, host: string): Promise<DomainResolveResult | null>;
export declare class DomainResolverService {
    private channelService;
    private connection;
    constructor(channelService: ChannelService, connection: TransactionalConnection);
    resolveByDomain(ctx: RequestContext, host: string): Promise<DomainResolveResult | null>;
    /** Channel -> ChannelResolveResult 的统一映射（渠道 token 与装修 customFields） */
    private toResult;
    resolveByCode(ctx: RequestContext, code: string): Promise<ChannelResolveResult | null>;
    /** 列出全部「可用店铺」（公开信息：code / 店铺名 / 序号 / 官方 / 是否默认渠道）。
     *
     *  这是多租户「永久可达」的数据源：前端据此判定 URL 首段的真伪、渲染店铺切换器，
     *  无需把渠道清单烘焙进构建产物，新增/启用渠道后最长一个缓存周期（前端 SWR）即生效。
     *
     *  - 排除 customFields.enabled === false 的渠道（如临时验证渠道 t24）；
     *  - 包含默认渠道并标记 isDefault，供前端提供「返回平台店」入口；
     *  - 排序：默认渠道优先，其余按 code 升序（与历史 tenant-channels.json 口径一致）；
     *  - **token 只回填「当前已解析渠道」**：调用方自己的 token 本就在请求头里，
     *    其他渠道的 token 不应再由这个公开查询批量下发。 */
    listShopChannels(ctx: RequestContext): Promise<ShopChannelEntry[]>;
    /** 平台首页「店铺发现」：按大类/细类/关键词/经济信息筛选 + 服务端分页。
     *  复用 listShopChannels 的可见性口径（停用渠道不返回、token 仅当前渠道）。
     *  传入 lat/lng 时计算距离与可达性；支持 recommend / name / distance / deliveryTime / rating 排序。 */
    discoverShopChannels(ctx: RequestContext, filter?: {
        group?: string | null;
        industry?: string | null;
        keyword?: string | null;
        sort?: string | null;
        page?: number | null;
        pageSize?: number | null;
        /** 评分下限（如 4.0 / 4.5）；未配置评分的店铺不参与该筛选 */
        minRating?: number | null;
        /** 价格区间下限/上限（元，闭区间）；未配置价格的店铺不参与该筛选 */
        priceMin?: number | null;
        priceMax?: number | null;
        /** 用户定位（GCJ-02） */
        lat?: number | null;
        lng?: number | null;
        /** 仅返回可配送店铺 */
        onlyServiceable?: boolean | null;
        /** 有免配送途径：deliveryFee=0 或 freeShippingThreshold>0 */
        freeDelivery?: boolean | null;
        /** 起送价上限（分） */
        maxMinOrder?: number | null;
        /** 预计送达上限（分钟） */
        maxDeliveryMinutes?: number | null;
        /** 存在优惠标签 */
        hasPromo?: boolean | null;
    }): Promise<ShopDiscoveryResult>;
    /** 推荐商品缓存：按语言缓存 60s，值为相对 preview 地址；图片前缀在响应时按请求域名拼接 */
    private readonly topProductsCache;
    private static readonly TOP_PRODUCTS_TTL_MS;
    /** 店铺卡片推荐商品上限：热销前 10（与 C 端横向滑动展示口径一致） */
    private static readonly SHOP_TOP_PRODUCTS_LIMIT;
    /** 按店铺补齐推荐商品（人工精选优先 → 近 30 天销量 → 上架顺序），失败不影响店铺发现主流程 */
    private attachTopProducts;
    /** 当前请求的资产绝对地址前缀（与 Asset.preview 默认解析口径一致） */
    private assetPrefixOf;
    /** 「今日热销」跨店商品流缓存（同推荐商品，按语言缓存 60s，相对图片地址） */
    private readonly hotProductsCache;
    /**
     * 平台首页「今日热销」：跨店商品按近 30 天销量降序，同销量按人工精选与上架顺序。
     * 默认渠道的商品属于平台自营测试数据，不进入热销流；同商品跨渠道只保留一条。
     */
    listHotProducts(ctx: RequestContext, limit?: number | null): Promise<ShopHotProduct[]>;
    /** 店铺详情页「本店热销」缓存：按「语言:渠道 code」隔离，60s 过期（不同店铺互不复用） */
    private readonly shopHotCache;
    /**
     * 店铺详情页「本店热销」：只取当前请求渠道（店铺）自己的商品，按近 30 天销量降序。
     * 与平台「今日热销」同口径（销量 → 人工精选 → 上架顺序），但限定单店；
     * 店铺暂无成交时由人工精选/上架顺序兜底，保证推荐位不空。
     */
    listShopHotProducts(ctx: RequestContext, limit?: number | null): Promise<ShopTopProduct[]>;
    /**
     * 店铺详情页「同城同类好店」：与当前店铺同属一个行业大类的其他官方店铺。
     * 排除当前店铺与默认渠道（平台自营测试数据）；复用店铺发现口径并补齐卡片推荐商品。
     */
    listSimilarShops(ctx: RequestContext, limit?: number | null): Promise<ShopChannelEntry[]>;
    /**
     * 平台站内商品搜索：按商品名跨店模糊匹配（仅官方店铺，不含默认渠道与餐饮外卖）。
     * 排序与今日热销一致（近 30 天销量 → 人工精选 → 上架顺序），同商品跨店只保留一条。
     */
    searchProducts(ctx: RequestContext, keyword: string, options?: {
        group?: string | null;
        industry?: string | null;
        limit?: number | null;
    }): Promise<ShopHotProduct[]>;
    /** 一条 SQL 取多个渠道的推荐商品候选（每店最多取 10 条在内存里截断） */
    private loadTopProducts;
}
/** 两点球面距离（米），Haversine */
export declare function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number;
/** 按 Asia/Shanghai 判断营业时间；支持跨天（22:00-02:00）；未配置/格式不识别视为营业 */
export declare function isOpenNow(hours: string | null, now?: Date): boolean;
/**
 * Channel -> 公开店铺条目的纯函数映射（便于单测）。
 *
 * token 仅当 channel.id === 当前 ctx 渠道时返回，其余为 null；
 * 这样公开查询不再具备「一次拉全站渠道 token」的能力，但当前店铺自身仍可用。
 */
export declare function toShopChannelEntries(channels: Array<{
    id: unknown;
    code: string;
    token: string;
    customFields?: unknown;
}>, currentChannelId: unknown): ShopChannelEntry[];
