import { Injectable } from '@nestjs/common';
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

/** 行业细类 → 平台首页大类。未设置行业时与外卖准入口径一致，按 catering 处理（归 food）。 */
const INDUSTRY_GROUP_MAP: Record<string, IndustryGroup> = {
    catering: 'food',
    entertainment: 'leisure',
    beauty: 'leisure',
    hotel: 'leisure',
    service: 'life',
    education: 'life',
    retail: 'other',
    fresh: 'other',
    other: 'other',
};

/** 行业细类归一到大类（纯函数，缺失/未知 → food 与 null 的餐饮默认口径一致） */
export function industryGroupOf(industryType: string | null | undefined): IndustryGroup {
    if (!industryType) return 'food';
    return INDUSTRY_GROUP_MAP[industryType] ?? 'other';
}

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
    geo: { lat: number; lng: number } | null;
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

/** Vendure 默认渠道的 code —— 标记 isDefault，便于前端提供「返回平台店」入口 */
const DEFAULT_CHANNEL_CODE = '__default_channel__';

/** 店铺发现单页上限：公开接口不接受无上限分页，避免一次拉全量渠道 */
const MAX_DISCOVERY_PAGE_SIZE = 200;

/** 细类中文名：让「美容美发」等行业热词可直接命中店铺（与前端展示口径一致） */
const INDUSTRY_KEYWORD_LABELS: Record<string, string> = {
    catering: '外卖',
    entertainment: '休闲娱乐',
    beauty: '美容美发',
    hotel: '酒店民宿',
    service: '生活服务',
    education: '教育培训',
    retail: '商超零售',
    fresh: '生鲜果蔬',
    other: '其他',
};

/** 大类中文名：让「休闲娱乐」等大类热词覆盖该大类下的全部店铺 */
const GROUP_KEYWORD_LABELS: Record<string, string> = {
    food: '外卖',
    leisure: '休闲娱乐',
    life: '生活服务',
    other: '商超购物',
};

/**
 * 按请求 Host 解析渠道（多租户路由/回调共用）。
 *
 * 使用 emptyCtx 跨 channel 查询，避免公共请求 ctx 的潜在 channel 过滤
 * （与 group-buy-plugin / distribution-plugin 的既定模式一致）。
 * 返回完整 Channel 实体，调用方可直接用于构造 RequestContext。
 */
export async function findChannelByDomain(
    channelService: ChannelService,
    host: string,
): Promise<Channel | undefined> {
    const normalizedHost = host.split(':')[0].toLowerCase();
    const emptyCtx = RequestContext.empty();
    const channels = await channelService.findAll(emptyCtx);
    return channels.items.find(channel =>
        ((channel.customFields as any)?.customDomains as string[] | undefined)?.some(
            d => d.toLowerCase() === normalizedHost,
        ),
    );
}

export async function resolveChannelByDomain(
    channelService: ChannelService,
    host: string,
): Promise<DomainResolveResult | null> {
    const channel = await findChannelByDomain(channelService, host);
    return channel ? { token: channel.token, code: channel.code } : null;
}

@Injectable()
export class DomainResolverService {
    constructor(
        private channelService: ChannelService,
        private connection: TransactionalConnection,
    ) {}

    async resolveByDomain(ctx: RequestContext, host: string): Promise<DomainResolveResult | null> {
        return resolveChannelByDomain(this.channelService, host);
    }

    /** Channel -> ChannelResolveResult 的统一映射（渠道 token 与装修 customFields） */
    private toResult(channel: { token: string; code: string; customFields: unknown }): ChannelResolveResult {
        const cf = (channel.customFields as any) || {};
        return {
            token: channel.token,
            code: channel.code,
            customFields: {
                shopName: cf.shopName ?? null,
                shopLogo: cf.shopLogo ?? null,
                billPayStoreImage: cf.billPayStoreImage ?? null,
                shopIntro: cf.shopIntro ?? null,
                servicePhone: cf.servicePhone ?? null,
                shopContent: cf.shopContent ?? null,
                displayTemplate: cf.displayTemplate ?? null,
                themeId: cf.themeId ?? null,
                showTenantSwitch: cf.showTenantSwitch === true,
                showDiyGallery: cf.showDiyGallery === true,
            },
        };
    }

    async resolveByCode(ctx: RequestContext, code: string): Promise<ChannelResolveResult | null> {
        const emptyCtx = RequestContext.empty();
        const channels = await this.channelService.findAll(emptyCtx);
        for (const channel of channels.items) {
            if (channel.code === code) {
                return this.toResult(channel);
            }
        }
        return null;
    }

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
    async listShopChannels(ctx: RequestContext): Promise<ShopChannelEntry[]> {
        const emptyCtx = RequestContext.empty();
        const channels = await this.channelService.findAll(emptyCtx);
        return toShopChannelEntries(channels.items as any[], ctx.channelId);
    }

    /** 平台首页「店铺发现」：按大类/细类/关键词/经济信息筛选 + 服务端分页。
     *  复用 listShopChannels 的可见性口径（停用渠道不返回、token 仅当前渠道）。
     *  传入 lat/lng 时计算距离与可达性；支持 recommend / name / distance / deliveryTime / rating 排序。 */
    async discoverShopChannels(
        ctx: RequestContext,
        filter: {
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
        } = {},
    ): Promise<ShopDiscoveryResult> {
        const all = await this.listShopChannels(ctx);
        const lat = typeof filter.lat === 'number' && Number.isFinite(filter.lat) ? filter.lat : null;
        const lng = typeof filter.lng === 'number' && Number.isFinite(filter.lng) ? filter.lng : null;
        if (lat != null && lng != null) {
            for (const entry of all) {
                if (!entry.geo) continue;
                const d = Math.round(haversineMeters(lat, lng, entry.geo.lat, entry.geo.lng));
                entry.distanceMeters = d;
                entry.serviceable = entry.serviceRadiusMeters == null ? true : d <= entry.serviceRadiusMeters;
            }
        }
        const group = (filter.group || 'all').toLowerCase();
        const industry = (filter.industry || '').toLowerCase();
        const keyword = (filter.keyword || '').trim().toLowerCase();
        const minRating = typeof filter.minRating === 'number' ? filter.minRating : null;
        const priceMin = typeof filter.priceMin === 'number' ? filter.priceMin : null;
        const priceMax = typeof filter.priceMax === 'number' ? filter.priceMax : null;

        let items = all.filter(entry => {
            if (group !== 'all' && entry.industryGroup !== group) return false;
            if (industry && (entry.industryType || '').toLowerCase() !== industry) return false;
            if (keyword) {
                // 名称/编码之外，也匹配细类与大类中文名：搜索建议里的行业热词可直接命中
                const hay = [
                    entry.name ?? '',
                    entry.code,
                    INDUSTRY_KEYWORD_LABELS[entry.industryType || ''] ?? '',
                    GROUP_KEYWORD_LABELS[entry.industryGroup] ?? '',
                ]
                    .join(' ')
                    .toLowerCase();
                if (!hay.includes(keyword)) return false;
            }
            // 评分/价格：无数据的店铺视为不命中（筛选即「有该属性且满足条件」）
            if (minRating != null && !(typeof entry.rating === 'number' && entry.rating >= minRating)) {
                return false;
            }
            if (priceMin != null && !(typeof entry.minPrice === 'number' && entry.minPrice >= priceMin)) {
                return false;
            }
            if (priceMax != null && !(typeof entry.minPrice === 'number' && entry.minPrice <= priceMax)) {
                return false;
            }
            if (filter.onlyServiceable && entry.serviceable === false) return false;
            if (filter.freeDelivery) {
                const free = entry.deliveryFee === 0 || (entry.freeShippingThreshold ?? 0) > 0;
                if (!free) return false;
            }
            if (filter.maxMinOrder != null) {
                if (!(typeof entry.minPrice === 'number' && entry.minPrice * 100 <= filter.maxMinOrder)) return false;
            }
            if (filter.maxDeliveryMinutes != null) {
                if (!(typeof entry.deliveryMinutes === 'number' && entry.deliveryMinutes <= filter.maxDeliveryMinutes)) return false;
            }
            if (filter.hasPromo && entry.promoTags.length === 0) return false;
            return true;
        });

        const sort = (filter.sort || 'recommend').toLowerCase();
        if (sort === 'name') {
            items = [...items].sort((a, b) => (a.name || a.code).localeCompare(b.name || b.code));
        } else if (sort === 'distance' && lat != null) {
            items = [...items].sort((a, b) => (a.distanceMeters ?? Infinity) - (b.distanceMeters ?? Infinity));
        } else if (sort === 'deliveryTime') {
            items = [...items].sort((a, b) => (a.deliveryMinutes ?? Infinity) - (b.deliveryMinutes ?? Infinity));
        } else if (sort === 'rating') {
            items = [...items].sort((a, b) => (b.rating ?? -1) - (a.rating ?? -1));
        } else {
            // recommend / official：官方优先，其余保持 code 升序（listShopChannels 已排序）
            items = [...items].sort((a, b) => {
                if (a.isOfficial !== b.isOfficial) return a.isOfficial ? -1 : 1;
                return a.code.localeCompare(b.code);
            });
        }

        const page = Math.max(1, Math.floor(filter.page || 1));
        const pageSize = Math.min(MAX_DISCOVERY_PAGE_SIZE, Math.max(1, Math.floor(filter.pageSize || 20)));
        const totalItems = items.length;
        const pageItems = items.slice((page - 1) * pageSize, page * pageSize);
        await this.attachTopProducts(ctx, pageItems);
        return {
            items: pageItems,
            totalItems,
            page,
            pageSize,
        };
    }

    /** 推荐商品缓存：按语言缓存 60s，值为相对 preview 地址；图片前缀在响应时按请求域名拼接 */
    private readonly topProductsCache = new Map<
        string,
        { at: number; byCode: Map<string, Array<Omit<ShopTopProduct, 'image'> & { imagePath: string | null }>> }
    >();

    private static readonly TOP_PRODUCTS_TTL_MS = 60_000;

    /** 店铺卡片推荐商品上限：热销前 10（与 C 端横向滑动展示口径一致） */
    private static readonly SHOP_TOP_PRODUCTS_LIMIT = 10;

    /** 按店铺补齐推荐商品（人工精选优先 → 近 30 天销量 → 上架顺序），失败不影响店铺发现主流程 */
    private async attachTopProducts(ctx: RequestContext, items: ShopChannelEntry[]): Promise<void> {
        if (!items.length) return;
        const languageCode = ctx.languageCode || 'zh_Hans';
        const now = Date.now();
        let cached = this.topProductsCache.get(languageCode);
        if (!cached || now - cached.at > DomainResolverService.TOP_PRODUCTS_TTL_MS) {
            cached = { at: now, byCode: new Map() };
            this.topProductsCache.set(languageCode, cached);
        }
        const missing = items.map(i => i.code).filter(code => !cached!.byCode.has(code));
        if (missing.length) {
            // 先占位空数组：查询异常或商品缺失的店铺不会反复回源
            for (const code of missing) cached.byCode.set(code, []);
            try {
                const rows = await this.loadTopProducts(languageCode, missing);
                for (const row of rows) {
                    const list = cached.byCode.get(row.channelCode);
                    if (!list || list.length >= DomainResolverService.SHOP_TOP_PRODUCTS_LIMIT) continue;
                    list.push({
                        id: row.id,
                        name: row.name,
                        slug: row.slug,
                        imagePath: row.image_path ?? null,
                        price: Number(row.price),
                        sales: Number(row.sales) || 0,
                    });
                }
            } catch {
                // 推荐商品属于增强信息，查询失败时保持空数组
            }
        }
        const assetPrefix = this.assetPrefixOf(ctx);
        for (const item of items) {
            const list = cached.byCode.get(item.code) ?? [];
            item.topProducts = list.map(p => ({
                id: p.id,
                name: p.name,
                slug: p.slug,
                image: p.imagePath
                    ? /^https?:\/\//.test(p.imagePath)
                        ? p.imagePath
                        : `${assetPrefix}${p.imagePath}`
                    : null,
                price: p.price,
                sales: p.sales,
            }));
        }
    }

    /** 当前请求的资产绝对地址前缀（与 Asset.preview 默认解析口径一致） */
    private assetPrefixOf(ctx: RequestContext): string {
        const req: any = (ctx as any).req;
        const protoHeader = req?.headers?.['x-forwarded-proto'];
        const protocol = (Array.isArray(protoHeader) ? protoHeader[0] : protoHeader) || 'https';
        const host = req?.headers?.host || 'www.lindabang.cn';
        return `${protocol}://${host}/assets/`;
    }

    /** 「今日热销」跨店商品流缓存（同推荐商品，按语言缓存 60s，相对图片地址） */
    private readonly hotProductsCache = new Map<
        string,
        {
            at: number;
            items: Array<Omit<ShopHotProduct, 'image'> & { imagePath: string | null }>;
        }
    >();

    /**
     * 平台首页「今日热销」：跨店商品按近 30 天销量降序，同销量按人工精选与上架顺序。
     * 默认渠道的商品属于平台自营测试数据，不进入热销流；同商品跨渠道只保留一条。
     */
    async listHotProducts(ctx: RequestContext, limit?: number | null): Promise<ShopHotProduct[]> {
        const entries = await this.listShopChannels(ctx);
        // 仅官方店进入热销流：未完成商户入驻的测试渠道（如 t21）不对外展示；默认渠道为平台自营测试数据
        const shops = entries.filter(e => e.code !== DEFAULT_CHANNEL_CODE && e.isOfficial);
        const languageCode = ctx.languageCode || 'zh_Hans';
        const now = Date.now();
        let cached = this.hotProductsCache.get(languageCode);
        if (!cached || now - cached.at > DomainResolverService.TOP_PRODUCTS_TTL_MS) {
            let items: Array<Omit<ShopHotProduct, 'image'> & { imagePath: string | null }> = [];
            try {
                const nameByCode = new Map(shops.map(s => [s.code, s.name || s.code]));
                const rows = await this.loadTopProducts(
                    languageCode,
                    shops.map(s => s.code),
                    'hot',
                );
                const seen = new Set<string>();
                for (const row of rows) {
                    if (seen.has(row.id)) continue;
                    seen.add(row.id);
                    items.push({
                        id: row.id,
                        name: row.name,
                        slug: row.slug,
                        imagePath: row.image_path ?? null,
                        price: Number(row.price),
                        sales: Number(row.sales) || 0,
                        shopCode: row.channelCode,
                        shopName: nameByCode.get(row.channelCode) || row.channelCode,
                    });
                }
            } catch {
                // 热销流属于首页增强模块，查询失败时返回空列表
                items = [];
            }
            cached = { at: now, items };
            this.hotProductsCache.set(languageCode, cached);
        }
        const prefix = this.assetPrefixOf(ctx);
        const max = Math.max(1, Math.min(20, Math.floor(limit || 10)));
        return cached.items.slice(0, max).map(p => ({
            ...p,
            image: p.imagePath
                ? /^https?:\/\//.test(p.imagePath)
                    ? p.imagePath
                    : `${prefix}${p.imagePath}`
                : null,
        }));
    }

    /** 店铺详情页「本店热销」缓存：按「语言:渠道 code」隔离，60s 过期（不同店铺互不复用） */
    private readonly shopHotCache = new Map<
        string,
        { at: number; items: Array<Omit<ShopTopProduct, 'image'> & { imagePath: string | null }> }
    >();

    /**
     * 店铺详情页「本店热销」：只取当前请求渠道（店铺）自己的商品，按近 30 天销量降序。
     * 与平台「今日热销」同口径（销量 → 人工精选 → 上架顺序），但限定单店；
     * 店铺暂无成交时由人工精选/上架顺序兜底，保证推荐位不空。
     */
    async listShopHotProducts(ctx: RequestContext, limit?: number | null): Promise<ShopTopProduct[]> {
        const code = ctx.channel?.code;
        if (!code) return [];
        const languageCode = ctx.languageCode || 'zh_Hans';
        const max = Math.max(1, Math.min(20, Math.floor(limit || 8)));
        const key = `${languageCode}:${code}`;
        const now = Date.now();
        let cached = this.shopHotCache.get(key);
        if (!cached || now - cached.at > DomainResolverService.TOP_PRODUCTS_TTL_MS) {
            let items: Array<Omit<ShopTopProduct, 'image'> & { imagePath: string | null }> = [];
            try {
                const rows = await this.loadTopProducts(languageCode, [code], 'hot');
                items = rows.slice(0, max).map(row => ({
                    id: row.id,
                    name: row.name,
                    slug: row.slug,
                    imagePath: row.image_path ?? null,
                    price: Number(row.price),
                    sales: Number(row.sales) || 0,
                }));
            } catch {
                // 本店热销属于店铺首页增强模块，查询失败时返回空列表（页面自动隐藏该区块）
                items = [];
            }
            cached = { at: now, items };
            this.shopHotCache.set(key, cached);
        }
        const prefix = this.assetPrefixOf(ctx);
        return cached.items.slice(0, max).map(p => ({
            id: p.id,
            name: p.name,
            slug: p.slug,
            image: p.imagePath
                ? /^https?:\/\//.test(p.imagePath)
                    ? p.imagePath
                    : `${prefix}${p.imagePath}`
                : null,
            price: p.price,
            sales: p.sales,
        }));
    }

    /**
     * 店铺详情页「同城同类好店」：与当前店铺同属一个行业大类的其他官方店铺。
     * 排除当前店铺与默认渠道（平台自营测试数据）；复用店铺发现口径并补齐卡片推荐商品。
     */
    async listSimilarShops(ctx: RequestContext, limit?: number | null): Promise<ShopChannelEntry[]> {
        const currentCode = ctx.channel?.code;
        if (!currentCode) return [];
        const entries = await this.listShopChannels(ctx);
        const current = entries.find(e => e.code === currentCode);
        if (!current) return [];
        const max = Math.max(1, Math.min(10, Math.floor(limit || 6)));
        const items = entries
            .filter(
                e =>
                    e.code !== current.code &&
                    e.code !== DEFAULT_CHANNEL_CODE &&
                    e.isOfficial &&
                    e.industryGroup === current.industryGroup,
            )
            .slice(0, max);
        await this.attachTopProducts(ctx, items);
        return items;
    }

    /**
     * 平台站内商品搜索：按商品名跨店模糊匹配（仅官方店铺，不含默认渠道与餐饮外卖）。
     * 排序与今日热销一致（近 30 天销量 → 人工精选 → 上架顺序），同商品跨店只保留一条。
     */
    async searchProducts(
        ctx: RequestContext,
        keyword: string,
        options: { group?: string | null; industry?: string | null; limit?: number | null } = {},
    ): Promise<ShopHotProduct[]> {
        const kw = (keyword || '').trim();
        if (!kw) return [];
        const entries = await this.listShopChannels(ctx);
        const group = (options.group || 'all').toLowerCase();
        const industry = (options.industry || '').toLowerCase();
        // 与平台站内搜索口径一致：排除默认渠道与餐饮（餐饮统一走外卖子应用），再按大类/细类收窄
        const shops = entries.filter(
            e =>
                e.code !== DEFAULT_CHANNEL_CODE &&
                e.isOfficial &&
                e.industryGroup !== 'food' &&
                (group === 'all' || e.industryGroup === group) &&
                (!industry || (e.industryType || '').toLowerCase() === industry),
        );
        if (!shops.length) return [];
        const languageCode = ctx.languageCode || 'zh_Hans';
        const nameByCode = new Map(shops.map(s => [s.code, s.name || s.code]));
        const max = Math.max(1, Math.min(30, Math.floor(options.limit || 20)));
        // LIKE 特殊字符转义：用户输入 % / _ 时按字面量匹配，避免全表命中
        const pattern = `%${kw.replace(/[\\%_]/g, m => `\\${m}`)}%`;
        let rows: Array<{
            channelCode: string;
            id: string;
            name: string;
            slug: string;
            image_path: string | null;
            price: number;
            sales: number;
        }> = [];
        try {
            rows = await this.connection.rawConnection.query(
                `SELECT c.code AS "channelCode",
                        p.id::text AS id,
                        pt.name AS name,
                        pt.slug AS slug,
                        COALESCE(fa.preview, la.preview) AS image_path,
                        pr.price AS price,
                        COALESCE(s.qty, 0)::int AS sales
                 FROM product p
                 JOIN product_channels_channel pc ON pc."productId" = p.id
                 JOIN channel c ON c.id = pc."channelId" AND c.code = ANY($2)
                 LEFT JOIN LATERAL (
                     SELECT t.name, t.slug
                     FROM product_translation t
                     WHERE t."baseId" = p.id
                     ORDER BY (t."languageCode" = $1) DESC, t."languageCode" ASC
                     LIMIT 1
                 ) pt ON true
                 LEFT JOIN asset fa ON fa.id = p."featuredAssetId"
                 LEFT JOIN LATERAL (
                     SELECT a.preview
                     FROM product_asset paj
                     JOIN asset a ON a.id = paj."assetId"
                     WHERE paj."productId" = p.id
                     ORDER BY paj."assetId"
                     LIMIT 1
                 ) la ON true
                 LEFT JOIN LATERAL (
                     SELECT MIN(pvp.price) AS price
                     FROM product_variant v
                     JOIN product_variant_price pvp ON pvp."variantId" = v.id AND pvp."channelId" = c.id
                     WHERE v."productId" = p.id AND v.enabled = true AND v."deletedAt" IS NULL
                 ) pr ON true
                 LEFT JOIN (
                     SELECT occ."channelId" AS channel_id,
                            v2."productId" AS product_id,
                            SUM(ol.quantity) AS qty
                     FROM order_line ol
                     JOIN "order" o ON o.id = ol."orderId"
                     JOIN order_channels_channel occ ON occ."orderId" = o.id
                     JOIN product_variant v2 ON v2.id = ol."productVariantId"
                     WHERE o."orderPlacedAt" >= now() - interval '30 days'
                       AND o.state NOT IN ('Cancelled', 'Modifying')
                     GROUP BY occ."channelId", v2."productId"
                 ) s ON s.channel_id = c.id AND s.product_id = p.id
                 WHERE p."deletedAt" IS NULL
                   AND p.enabled = true
                   AND pr.price IS NOT NULL
                   AND pr.price > 0
                   AND pt.name IS NOT NULL
                   AND pt.name ILIKE $3
                 ORDER BY COALESCE(s.qty, 0) DESC,
                          COALESCE(p."customFieldsHomerecommend", false) DESC,
                          COALESCE(p."customFieldsHomerecommendsort", 0) DESC,
                          c.code ASC,
                          p.id ASC
                 LIMIT $4`,
                [languageCode, shops.map(s => s.code), pattern, max * 3],
            );
        } catch {
            // 商品搜索属于增强能力，查询失败时返回空列表（店铺结果不受影响）
            rows = [];
        }
        const prefix = this.assetPrefixOf(ctx);
        const seen = new Set<string>();
        const items: ShopHotProduct[] = [];
        for (const row of rows) {
            if (seen.has(row.id)) continue;
            seen.add(row.id);
            items.push({
                id: row.id,
                name: row.name,
                slug: row.slug,
                image: row.image_path
                    ? /^https?:\/\//.test(row.image_path)
                        ? row.image_path
                        : `${prefix}${row.image_path}`
                    : null,
                price: Number(row.price),
                sales: Number(row.sales) || 0,
                shopCode: row.channelCode,
                shopName: nameByCode.get(row.channelCode) || row.channelCode,
            });
            if (items.length >= max) break;
        }
        return items;
    }

    /** 一条 SQL 取多个渠道的推荐商品候选（每店最多取 10 条在内存里截断） */
    private async loadTopProducts(
        languageCode: string,
        channelCodes: string[],
        orderBy: 'channel' | 'hot' = 'channel',
    ): Promise<
        Array<{
            channelCode: string;
            id: string;
            name: string;
            slug: string;
            image_path: string | null;
            price: number;
            sales: number;
        }>
    > {
        return this.connection.rawConnection.query(
            `SELECT c.code AS "channelCode",
                    p.id::text AS id,
                    pt.name AS name,
                    pt.slug AS slug,
                    COALESCE(fa.preview, la.preview) AS image_path,
                    pr.price AS price,
                    COALESCE(s.qty, 0)::int AS sales
             FROM product p
             JOIN product_channels_channel pc ON pc."productId" = p.id
             JOIN channel c ON c.id = pc."channelId" AND c.code = ANY($2)
             LEFT JOIN LATERAL (
                 SELECT t.name, t.slug
                 FROM product_translation t
                 WHERE t."baseId" = p.id
                 ORDER BY (t."languageCode" = $1) DESC, t."languageCode" ASC
                 LIMIT 1
             ) pt ON true
             LEFT JOIN asset fa ON fa.id = p."featuredAssetId"
             LEFT JOIN LATERAL (
                 SELECT a.preview
                 FROM product_asset paj
                 JOIN asset a ON a.id = paj."assetId"
                 WHERE paj."productId" = p.id
                 ORDER BY paj."assetId"
                 LIMIT 1
             ) la ON true
             LEFT JOIN LATERAL (
                 SELECT MIN(pvp.price) AS price
                 FROM product_variant v
                 JOIN product_variant_price pvp ON pvp."variantId" = v.id AND pvp."channelId" = c.id
                 WHERE v."productId" = p.id AND v.enabled = true AND v."deletedAt" IS NULL
             ) pr ON true
             LEFT JOIN (
                 SELECT occ."channelId" AS channel_id,
                        v2."productId" AS product_id,
                        SUM(ol.quantity) AS qty
                 FROM order_line ol
                 JOIN "order" o ON o.id = ol."orderId"
                 JOIN order_channels_channel occ ON occ."orderId" = o.id
                 JOIN product_variant v2 ON v2.id = ol."productVariantId"
                 WHERE o."orderPlacedAt" >= now() - interval '30 days'
                   AND o.state NOT IN ('Cancelled', 'Modifying')
                 GROUP BY occ."channelId", v2."productId"
             ) s ON s.channel_id = c.id AND s.product_id = p.id
             WHERE p."deletedAt" IS NULL
               AND p.enabled = true
               AND pr.price IS NOT NULL
               AND pr.price > 0
               AND pt.name IS NOT NULL
             ORDER BY ${
                 orderBy === 'hot'
                     ? `COALESCE(s.qty, 0) DESC,
                        COALESCE(p."customFieldsHomerecommend", false) DESC,
                        COALESCE(p."customFieldsHomerecommendsort", 0) DESC,
                        c.code ASC,
                        p.id ASC`
                     : `c.code ASC,
                        COALESCE(p."customFieldsHomerecommend", false) DESC,
                        COALESCE(p."customFieldsHomerecommendsort", 0) DESC,
                        COALESCE(s.qty, 0) DESC,
                        p.id ASC`
             }`,
            [languageCode, channelCodes],
        );
    }
}

/** 两点球面距离（米），Haversine */
export function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
    const R = 6371000;
    const rad = (v: number) => (v * Math.PI) / 180;
    const dLat = rad(lat2 - lat1);
    const dLng = rad(lng2 - lng1);
    const a = Math.sin(dLat / 2) ** 2
        + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(a));
}

/** 按 Asia/Shanghai 判断营业时间；支持跨天（22:00-02:00）；未配置/格式不识别视为营业 */
export function isOpenNow(hours: string | null, now = new Date()): boolean {
    if (!hours) return true;
    const m = /^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})$/.exec(hours.trim());
    if (!m) return true;
    const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', hour12: false,
    }).formatToParts(now);
    const hh = Number(parts.find(p => p.type === 'hour')?.value ?? 0);
    const mm = Number(parts.find(p => p.type === 'minute')?.value ?? 0);
    const cur = hh * 60 + mm;
    const start = Number(m[1]) * 60 + Number(m[2]);
    const end = Number(m[3]) * 60 + Number(m[4]);
    return start <= end ? cur >= start && cur <= end : cur >= start || cur <= end;
}

function buildPromoTags(cf: any): string[] {
    const tags: string[] = [];
    if (typeof cf.waimaiPromoText === 'string' && cf.waimaiPromoText.trim()) {
        tags.push(cf.waimaiPromoText.trim());
    }
    if (cf.deliveryFee === 0) tags.push('免配送费');
    if (typeof cf.freeShippingThreshold === 'number' && cf.freeShippingThreshold > 0) {
        tags.push(`满${Math.floor(cf.freeShippingThreshold / 100)}元免配送`);
    }
    if (typeof cf.firstBuyDiscount === 'number' && cf.firstBuyDiscount > 0) {
        tags.push('新客立减');
    }
    return Array.from(new Set(tags)).slice(0, 3);
}

/**
 * Channel -> 公开店铺条目的纯函数映射（便于单测）。
 *
 * token 仅当 channel.id === 当前 ctx 渠道时返回，其余为 null；
 * 这样公开查询不再具备「一次拉全站渠道 token」的能力，但当前店铺自身仍可用。
 */
export function toShopChannelEntries(
    channels: Array<{ id: unknown; code: string; token: string; customFields?: unknown }>,
    currentChannelId: unknown,
): ShopChannelEntry[] {
    return channels
        .filter(channel => (channel.customFields as any)?.enabled !== false)
        .map(channel => {
            const cf = (channel.customFields as any) || {};
            const isDefault = channel.code === DEFAULT_CHANNEL_CODE;
            const industryType = cf.industryType ?? null;
            const loc = cf.defaultLocation;
            const geo =
                loc && typeof loc.lat === 'number' && typeof loc.lng === 'number'
                    ? { lat: loc.lat, lng: loc.lng }
                    : null;
            return {
                code: channel.code,
                token: String(channel.id) === String(currentChannelId) ? channel.token : null,
                name: cf.shopName ?? null,
                tenantNo: cf.tenantNo ?? null,
                isOfficial: isDefault || cf.isOfficial === true,
                isDefault,
                industryType,
                industryGroup: industryGroupOf(industryType),
                logo: cf.shopLogo ?? null,
                rating: typeof cf.rating === 'number' ? cf.rating : null,
                businessHours: typeof cf.businessHours === 'string' && cf.businessHours ? cf.businessHours : null,
                geo,
                businessStatus: cf.enabled === false ? 'closed' : 'open',
                // minOrderAmount 以「分」存储；对外统一转为「元」展示，0/未配置视为不限
                minPrice:
                    typeof cf.minOrderAmount === 'number' && cf.minOrderAmount > 0
                        ? cf.minOrderAmount / 100
                        : typeof cf.minPrice === 'number'
                          ? cf.minPrice
                          : null,
                channelId: Number(channel.id),
                monthlySales: Number(cf.monthlySales ?? cf.waimaiMonthlySales ?? 0),
                deliveryMinutes: typeof cf.deliveryMinutes === 'number' ? cf.deliveryMinutes : null,
                deliveryFee: typeof cf.deliveryFee === 'number' ? cf.deliveryFee : null,
                freeShippingThreshold: typeof cf.freeShippingThreshold === 'number' ? cf.freeShippingThreshold : null,
                promoText: typeof cf.waimaiPromoText === 'string' && cf.waimaiPromoText ? cf.waimaiPromoText : null,
                promoTags: buildPromoTags(cf),
                openNow: isOpenNow(cf.waimaiBusinessHours ?? cf.businessHours ?? null),
                serviceRadiusMeters: typeof cf.serviceRadiusMeters === 'number' ? cf.serviceRadiusMeters : null,
                distanceMeters: null,
                serviceable: null,
                // 推荐商品由 discoverShopChannels 分页后批量补齐，其余场景保持空数组
                topProducts: [],
            };
        })
        .sort((a, b) => {
            if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
            return a.code.localeCompare(b.code);
        });
}
