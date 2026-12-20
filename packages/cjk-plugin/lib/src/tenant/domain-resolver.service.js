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
var DomainResolverService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.DomainResolverService = void 0;
exports.industryGroupOf = industryGroupOf;
exports.findChannelByDomain = findChannelByDomain;
exports.resolveChannelByDomain = resolveChannelByDomain;
exports.haversineMeters = haversineMeters;
exports.isOpenNow = isOpenNow;
exports.toShopChannelEntries = toShopChannelEntries;
const common_1 = require("@nestjs/common");
const core_1 = require("@vendure/core");
/** 行业细类 → 平台首页大类。未设置行业时与外卖准入口径一致，按 catering 处理（归 food）。 */
const INDUSTRY_GROUP_MAP = {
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
function industryGroupOf(industryType) {
    var _a;
    if (!industryType)
        return 'food';
    return (_a = INDUSTRY_GROUP_MAP[industryType]) !== null && _a !== void 0 ? _a : 'other';
}
/** Vendure 默认渠道的 code —— 标记 isDefault，便于前端提供「返回平台店」入口 */
const DEFAULT_CHANNEL_CODE = '__default_channel__';
/** 店铺发现单页上限：公开接口不接受无上限分页，避免一次拉全量渠道 */
const MAX_DISCOVERY_PAGE_SIZE = 200;
/** 细类中文名：让「美容美发」等行业热词可直接命中店铺（与前端展示口径一致） */
const INDUSTRY_KEYWORD_LABELS = {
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
const GROUP_KEYWORD_LABELS = {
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
async function findChannelByDomain(channelService, host) {
    const normalizedHost = host.split(':')[0].toLowerCase();
    const emptyCtx = core_1.RequestContext.empty();
    const channels = await channelService.findAll(emptyCtx);
    return channels.items.find(channel => {
        var _a, _b;
        return (_b = (_a = channel.customFields) === null || _a === void 0 ? void 0 : _a.customDomains) === null || _b === void 0 ? void 0 : _b.some(d => d.toLowerCase() === normalizedHost);
    });
}
async function resolveChannelByDomain(channelService, host) {
    const channel = await findChannelByDomain(channelService, host);
    return channel ? { token: channel.token, code: channel.code } : null;
}
let DomainResolverService = DomainResolverService_1 = class DomainResolverService {
    constructor(channelService, connection) {
        this.channelService = channelService;
        this.connection = connection;
        /** 推荐商品缓存：按语言缓存 60s，值为相对 preview 地址；图片前缀在响应时按请求域名拼接 */
        this.topProductsCache = new Map();
        /** 「今日热销」跨店商品流缓存（同推荐商品，按语言缓存 60s，相对图片地址） */
        this.hotProductsCache = new Map();
        /** 店铺详情页「本店热销」缓存：按「语言:渠道 code」隔离，60s 过期（不同店铺互不复用） */
        this.shopHotCache = new Map();
    }
    async resolveByDomain(ctx, host) {
        return resolveChannelByDomain(this.channelService, host);
    }
    /** Channel -> ChannelResolveResult 的统一映射（渠道 token 与装修 customFields） */
    toResult(channel) {
        var _a, _b, _c, _d, _e, _f, _g, _h;
        const cf = channel.customFields || {};
        return {
            token: channel.token,
            code: channel.code,
            customFields: {
                shopName: (_a = cf.shopName) !== null && _a !== void 0 ? _a : null,
                shopLogo: (_b = cf.shopLogo) !== null && _b !== void 0 ? _b : null,
                billPayStoreImage: (_c = cf.billPayStoreImage) !== null && _c !== void 0 ? _c : null,
                shopIntro: (_d = cf.shopIntro) !== null && _d !== void 0 ? _d : null,
                servicePhone: (_e = cf.servicePhone) !== null && _e !== void 0 ? _e : null,
                shopContent: (_f = cf.shopContent) !== null && _f !== void 0 ? _f : null,
                displayTemplate: (_g = cf.displayTemplate) !== null && _g !== void 0 ? _g : null,
                themeId: (_h = cf.themeId) !== null && _h !== void 0 ? _h : null,
                showTenantSwitch: cf.showTenantSwitch === true,
                showDiyGallery: cf.showDiyGallery === true,
            },
        };
    }
    async resolveByCode(ctx, code) {
        const emptyCtx = core_1.RequestContext.empty();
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
    async listShopChannels(ctx) {
        const emptyCtx = core_1.RequestContext.empty();
        const channels = await this.channelService.findAll(emptyCtx);
        return toShopChannelEntries(channels.items, ctx.channelId);
    }
    /** 平台首页「店铺发现」：按大类/细类/关键词/经济信息筛选 + 服务端分页。
     *  复用 listShopChannels 的可见性口径（停用渠道不返回、token 仅当前渠道）。
     *  传入 lat/lng 时计算距离与可达性；支持 recommend / name / distance / deliveryTime / rating 排序。 */
    async discoverShopChannels(ctx, filter = {}) {
        const all = await this.listShopChannels(ctx);
        const lat = typeof filter.lat === 'number' && Number.isFinite(filter.lat) ? filter.lat : null;
        const lng = typeof filter.lng === 'number' && Number.isFinite(filter.lng) ? filter.lng : null;
        if (lat != null && lng != null) {
            for (const entry of all) {
                if (!entry.geo)
                    continue;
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
            var _a, _b, _c, _d;
            if (group !== 'all' && entry.industryGroup !== group)
                return false;
            if (industry && (entry.industryType || '').toLowerCase() !== industry)
                return false;
            if (keyword) {
                // 名称/编码之外，也匹配细类与大类中文名：搜索建议里的行业热词可直接命中
                const hay = [
                    (_a = entry.name) !== null && _a !== void 0 ? _a : '',
                    entry.code,
                    (_b = INDUSTRY_KEYWORD_LABELS[entry.industryType || '']) !== null && _b !== void 0 ? _b : '',
                    (_c = GROUP_KEYWORD_LABELS[entry.industryGroup]) !== null && _c !== void 0 ? _c : '',
                ]
                    .join(' ')
                    .toLowerCase();
                if (!hay.includes(keyword))
                    return false;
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
            if (filter.onlyServiceable && entry.serviceable === false)
                return false;
            if (filter.freeDelivery) {
                const free = entry.deliveryFee === 0 || ((_d = entry.freeShippingThreshold) !== null && _d !== void 0 ? _d : 0) > 0;
                if (!free)
                    return false;
            }
            if (filter.maxMinOrder != null) {
                if (!(typeof entry.minPrice === 'number' && entry.minPrice * 100 <= filter.maxMinOrder))
                    return false;
            }
            if (filter.maxDeliveryMinutes != null) {
                if (!(typeof entry.deliveryMinutes === 'number' && entry.deliveryMinutes <= filter.maxDeliveryMinutes))
                    return false;
            }
            if (filter.hasPromo && entry.promoTags.length === 0)
                return false;
            return true;
        });
        const sort = (filter.sort || 'recommend').toLowerCase();
        if (sort === 'name') {
            items = [...items].sort((a, b) => (a.name || a.code).localeCompare(b.name || b.code));
        }
        else if (sort === 'distance' && lat != null) {
            items = [...items].sort((a, b) => { var _a, _b; return ((_a = a.distanceMeters) !== null && _a !== void 0 ? _a : Infinity) - ((_b = b.distanceMeters) !== null && _b !== void 0 ? _b : Infinity); });
        }
        else if (sort === 'deliveryTime') {
            items = [...items].sort((a, b) => { var _a, _b; return ((_a = a.deliveryMinutes) !== null && _a !== void 0 ? _a : Infinity) - ((_b = b.deliveryMinutes) !== null && _b !== void 0 ? _b : Infinity); });
        }
        else if (sort === 'rating') {
            items = [...items].sort((a, b) => { var _a, _b; return ((_a = b.rating) !== null && _a !== void 0 ? _a : -1) - ((_b = a.rating) !== null && _b !== void 0 ? _b : -1); });
        }
        else {
            // recommend / official：官方优先，其余保持 code 升序（listShopChannels 已排序）
            items = [...items].sort((a, b) => {
                if (a.isOfficial !== b.isOfficial)
                    return a.isOfficial ? -1 : 1;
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
    /** 按店铺补齐推荐商品（人工精选优先 → 近 30 天销量 → 上架顺序），失败不影响店铺发现主流程 */
    async attachTopProducts(ctx, items) {
        var _a, _b;
        if (!items.length)
            return;
        const languageCode = ctx.languageCode || 'zh_Hans';
        const now = Date.now();
        let cached = this.topProductsCache.get(languageCode);
        if (!cached || now - cached.at > DomainResolverService_1.TOP_PRODUCTS_TTL_MS) {
            cached = { at: now, byCode: new Map() };
            this.topProductsCache.set(languageCode, cached);
        }
        const missing = items.map(i => i.code).filter(code => !cached.byCode.has(code));
        if (missing.length) {
            // 先占位空数组：查询异常或商品缺失的店铺不会反复回源
            for (const code of missing)
                cached.byCode.set(code, []);
            try {
                const rows = await this.loadTopProducts(languageCode, missing);
                for (const row of rows) {
                    const list = cached.byCode.get(row.channelCode);
                    if (!list || list.length >= DomainResolverService_1.SHOP_TOP_PRODUCTS_LIMIT)
                        continue;
                    list.push({
                        id: row.id,
                        name: row.name,
                        slug: row.slug,
                        imagePath: (_a = row.image_path) !== null && _a !== void 0 ? _a : null,
                        price: Number(row.price),
                        sales: Number(row.sales) || 0,
                    });
                }
            }
            catch (_c) {
                // 推荐商品属于增强信息，查询失败时保持空数组
            }
        }
        const assetPrefix = this.assetPrefixOf(ctx);
        for (const item of items) {
            const list = (_b = cached.byCode.get(item.code)) !== null && _b !== void 0 ? _b : [];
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
    assetPrefixOf(ctx) {
        var _a, _b;
        const req = ctx.req;
        const protoHeader = (_a = req === null || req === void 0 ? void 0 : req.headers) === null || _a === void 0 ? void 0 : _a['x-forwarded-proto'];
        const protocol = (Array.isArray(protoHeader) ? protoHeader[0] : protoHeader) || 'https';
        const host = ((_b = req === null || req === void 0 ? void 0 : req.headers) === null || _b === void 0 ? void 0 : _b.host) || 'www.lindabang.cn';
        return `${protocol}://${host}/assets/`;
    }
    /**
     * 平台首页「今日热销」：跨店商品按近 30 天销量降序，同销量按人工精选与上架顺序。
     * 默认渠道的商品属于平台自营测试数据，不进入热销流；同商品跨渠道只保留一条。
     */
    async listHotProducts(ctx, limit) {
        var _a;
        const entries = await this.listShopChannels(ctx);
        // 仅官方店进入热销流：未完成商户入驻的测试渠道（如 t21）不对外展示；默认渠道为平台自营测试数据
        const shops = entries.filter(e => e.code !== DEFAULT_CHANNEL_CODE && e.isOfficial);
        const languageCode = ctx.languageCode || 'zh_Hans';
        const now = Date.now();
        let cached = this.hotProductsCache.get(languageCode);
        if (!cached || now - cached.at > DomainResolverService_1.TOP_PRODUCTS_TTL_MS) {
            let items = [];
            try {
                const nameByCode = new Map(shops.map(s => [s.code, s.name || s.code]));
                const rows = await this.loadTopProducts(languageCode, shops.map(s => s.code), 'hot');
                const seen = new Set();
                for (const row of rows) {
                    if (seen.has(row.id))
                        continue;
                    seen.add(row.id);
                    items.push({
                        id: row.id,
                        name: row.name,
                        slug: row.slug,
                        imagePath: (_a = row.image_path) !== null && _a !== void 0 ? _a : null,
                        price: Number(row.price),
                        sales: Number(row.sales) || 0,
                        shopCode: row.channelCode,
                        shopName: nameByCode.get(row.channelCode) || row.channelCode,
                    });
                }
            }
            catch (_b) {
                // 热销流属于首页增强模块，查询失败时返回空列表
                items = [];
            }
            cached = { at: now, items };
            this.hotProductsCache.set(languageCode, cached);
        }
        const prefix = this.assetPrefixOf(ctx);
        const max = Math.max(1, Math.min(20, Math.floor(limit || 10)));
        return cached.items.slice(0, max).map(p => (Object.assign(Object.assign({}, p), { image: p.imagePath
                ? /^https?:\/\//.test(p.imagePath)
                    ? p.imagePath
                    : `${prefix}${p.imagePath}`
                : null })));
    }
    /**
     * 店铺详情页「本店热销」：只取当前请求渠道（店铺）自己的商品，按近 30 天销量降序。
     * 与平台「今日热销」同口径（销量 → 人工精选 → 上架顺序），但限定单店；
     * 店铺暂无成交时由人工精选/上架顺序兜底，保证推荐位不空。
     */
    async listShopHotProducts(ctx, limit) {
        var _a;
        const code = (_a = ctx.channel) === null || _a === void 0 ? void 0 : _a.code;
        if (!code)
            return [];
        const languageCode = ctx.languageCode || 'zh_Hans';
        const max = Math.max(1, Math.min(20, Math.floor(limit || 8)));
        const key = `${languageCode}:${code}`;
        const now = Date.now();
        let cached = this.shopHotCache.get(key);
        if (!cached || now - cached.at > DomainResolverService_1.TOP_PRODUCTS_TTL_MS) {
            let items = [];
            try {
                const rows = await this.loadTopProducts(languageCode, [code], 'hot');
                items = rows.slice(0, max).map(row => {
                    var _a;
                    return ({
                        id: row.id,
                        name: row.name,
                        slug: row.slug,
                        imagePath: (_a = row.image_path) !== null && _a !== void 0 ? _a : null,
                        price: Number(row.price),
                        sales: Number(row.sales) || 0,
                    });
                });
            }
            catch (_b) {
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
    async listSimilarShops(ctx, limit) {
        var _a;
        const currentCode = (_a = ctx.channel) === null || _a === void 0 ? void 0 : _a.code;
        if (!currentCode)
            return [];
        const entries = await this.listShopChannels(ctx);
        const current = entries.find(e => e.code === currentCode);
        if (!current)
            return [];
        const max = Math.max(1, Math.min(10, Math.floor(limit || 6)));
        const items = entries
            .filter(e => e.code !== current.code &&
            e.code !== DEFAULT_CHANNEL_CODE &&
            e.isOfficial &&
            e.industryGroup === current.industryGroup)
            .slice(0, max);
        await this.attachTopProducts(ctx, items);
        return items;
    }
    /**
     * 平台站内商品搜索：按商品名跨店模糊匹配（仅官方店铺，不含默认渠道与餐饮外卖）。
     * 排序与今日热销一致（近 30 天销量 → 人工精选 → 上架顺序），同商品跨店只保留一条。
     */
    async searchProducts(ctx, keyword, options = {}) {
        const kw = (keyword || '').trim();
        if (!kw)
            return [];
        const entries = await this.listShopChannels(ctx);
        const group = (options.group || 'all').toLowerCase();
        const industry = (options.industry || '').toLowerCase();
        // 与平台站内搜索口径一致：排除默认渠道与餐饮（餐饮统一走外卖子应用），再按大类/细类收窄
        const shops = entries.filter(e => e.code !== DEFAULT_CHANNEL_CODE &&
            e.isOfficial &&
            e.industryGroup !== 'food' &&
            (group === 'all' || e.industryGroup === group) &&
            (!industry || (e.industryType || '').toLowerCase() === industry));
        if (!shops.length)
            return [];
        const languageCode = ctx.languageCode || 'zh_Hans';
        const nameByCode = new Map(shops.map(s => [s.code, s.name || s.code]));
        const max = Math.max(1, Math.min(30, Math.floor(options.limit || 20)));
        // LIKE 特殊字符转义：用户输入 % / _ 时按字面量匹配，避免全表命中
        const pattern = `%${kw.replace(/[\\%_]/g, m => `\\${m}`)}%`;
        let rows = [];
        try {
            rows = await this.connection.rawConnection.query(`SELECT c.code AS "channelCode",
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
                 LIMIT $4`, [languageCode, shops.map(s => s.code), pattern, max * 3]);
        }
        catch (_a) {
            // 商品搜索属于增强能力，查询失败时返回空列表（店铺结果不受影响）
            rows = [];
        }
        const prefix = this.assetPrefixOf(ctx);
        const seen = new Set();
        const items = [];
        for (const row of rows) {
            if (seen.has(row.id))
                continue;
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
            if (items.length >= max)
                break;
        }
        return items;
    }
    /** 一条 SQL 取多个渠道的推荐商品候选（每店最多取 10 条在内存里截断） */
    async loadTopProducts(languageCode, channelCodes, orderBy = 'channel') {
        return this.connection.rawConnection.query(`SELECT c.code AS "channelCode",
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
             ORDER BY ${orderBy === 'hot'
            ? `COALESCE(s.qty, 0) DESC,
                        COALESCE(p."customFieldsHomerecommend", false) DESC,
                        COALESCE(p."customFieldsHomerecommendsort", 0) DESC,
                        c.code ASC,
                        p.id ASC`
            : `c.code ASC,
                        COALESCE(p."customFieldsHomerecommend", false) DESC,
                        COALESCE(p."customFieldsHomerecommendsort", 0) DESC,
                        COALESCE(s.qty, 0) DESC,
                        p.id ASC`}`, [languageCode, channelCodes]);
    }
};
exports.DomainResolverService = DomainResolverService;
DomainResolverService.TOP_PRODUCTS_TTL_MS = 60000;
/** 店铺卡片推荐商品上限：热销前 10（与 C 端横向滑动展示口径一致） */
DomainResolverService.SHOP_TOP_PRODUCTS_LIMIT = 10;
exports.DomainResolverService = DomainResolverService = DomainResolverService_1 = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [core_1.ChannelService,
        core_1.TransactionalConnection])
], DomainResolverService);
/** 两点球面距离（米），Haversine */
function haversineMeters(lat1, lng1, lat2, lng2) {
    const R = 6371000;
    const rad = (v) => (v * Math.PI) / 180;
    const dLat = rad(lat2 - lat1);
    const dLng = rad(lng2 - lng1);
    const a = Math.sin(dLat / 2) ** 2
        + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(a));
}
/** 按 Asia/Shanghai 判断营业时间；支持跨天（22:00-02:00）；未配置/格式不识别视为营业 */
function isOpenNow(hours, now = new Date()) {
    var _a, _b, _c, _d;
    if (!hours)
        return true;
    const m = /^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})$/.exec(hours.trim());
    if (!m)
        return true;
    const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', hour12: false,
    }).formatToParts(now);
    const hh = Number((_b = (_a = parts.find(p => p.type === 'hour')) === null || _a === void 0 ? void 0 : _a.value) !== null && _b !== void 0 ? _b : 0);
    const mm = Number((_d = (_c = parts.find(p => p.type === 'minute')) === null || _c === void 0 ? void 0 : _c.value) !== null && _d !== void 0 ? _d : 0);
    const cur = hh * 60 + mm;
    const start = Number(m[1]) * 60 + Number(m[2]);
    const end = Number(m[3]) * 60 + Number(m[4]);
    return start <= end ? cur >= start && cur <= end : cur >= start || cur <= end;
}
function buildPromoTags(cf) {
    const tags = [];
    if (typeof cf.waimaiPromoText === 'string' && cf.waimaiPromoText.trim()) {
        tags.push(cf.waimaiPromoText.trim());
    }
    if (cf.deliveryFee === 0)
        tags.push('免配送费');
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
function toShopChannelEntries(channels, currentChannelId) {
    return channels
        .filter(channel => { var _a; return ((_a = channel.customFields) === null || _a === void 0 ? void 0 : _a.enabled) !== false; })
        .map(channel => {
        var _a, _b, _c, _d, _e, _f, _g, _h;
        const cf = channel.customFields || {};
        const isDefault = channel.code === DEFAULT_CHANNEL_CODE;
        const industryType = (_a = cf.industryType) !== null && _a !== void 0 ? _a : null;
        const loc = cf.defaultLocation;
        const geo = loc && typeof loc.lat === 'number' && typeof loc.lng === 'number'
            ? { lat: loc.lat, lng: loc.lng }
            : null;
        return {
            code: channel.code,
            token: String(channel.id) === String(currentChannelId) ? channel.token : null,
            name: (_b = cf.shopName) !== null && _b !== void 0 ? _b : null,
            tenantNo: (_c = cf.tenantNo) !== null && _c !== void 0 ? _c : null,
            isOfficial: isDefault || cf.isOfficial === true,
            isDefault,
            industryType,
            industryGroup: industryGroupOf(industryType),
            logo: (_d = cf.shopLogo) !== null && _d !== void 0 ? _d : null,
            rating: typeof cf.rating === 'number' ? cf.rating : null,
            businessHours: typeof cf.businessHours === 'string' && cf.businessHours ? cf.businessHours : null,
            geo,
            businessStatus: cf.enabled === false ? 'closed' : 'open',
            // minOrderAmount 以「分」存储；对外统一转为「元」展示，0/未配置视为不限
            minPrice: typeof cf.minOrderAmount === 'number' && cf.minOrderAmount > 0
                ? cf.minOrderAmount / 100
                : typeof cf.minPrice === 'number'
                    ? cf.minPrice
                    : null,
            channelId: Number(channel.id),
            monthlySales: Number((_f = (_e = cf.monthlySales) !== null && _e !== void 0 ? _e : cf.waimaiMonthlySales) !== null && _f !== void 0 ? _f : 0),
            deliveryMinutes: typeof cf.deliveryMinutes === 'number' ? cf.deliveryMinutes : null,
            deliveryFee: typeof cf.deliveryFee === 'number' ? cf.deliveryFee : null,
            freeShippingThreshold: typeof cf.freeShippingThreshold === 'number' ? cf.freeShippingThreshold : null,
            promoText: typeof cf.waimaiPromoText === 'string' && cf.waimaiPromoText ? cf.waimaiPromoText : null,
            promoTags: buildPromoTags(cf),
            openNow: isOpenNow((_h = (_g = cf.waimaiBusinessHours) !== null && _g !== void 0 ? _g : cf.businessHours) !== null && _h !== void 0 ? _h : null),
            serviceRadiusMeters: typeof cf.serviceRadiusMeters === 'number' ? cf.serviceRadiusMeters : null,
            distanceMeters: null,
            serviceable: null,
            // 推荐商品由 discoverShopChannels 分页后批量补齐，其余场景保持空数组
            topProducts: [],
        };
    })
        .sort((a, b) => {
        if (a.isDefault !== b.isDefault)
            return a.isDefault ? -1 : 1;
        return a.code.localeCompare(b.code);
    });
}
//# sourceMappingURL=domain-resolver.service.js.map