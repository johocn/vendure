"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.tenantChannelCustomFields = void 0;
const core_1 = require("@vendure/core");
exports.tenantChannelCustomFields = {
    Channel: [
        {
            name: 'couponStackable',
            type: 'boolean',
            defaultValue: false,
            label: [{ languageCode: core_1.LanguageCode.zh_Hans, value: '优惠券可叠加' }],
        },
        {
            name: 'maxStackableCount',
            type: 'int',
            nullable: true,
            label: [{ languageCode: core_1.LanguageCode.zh_Hans, value: '最大叠加数量' }],
        },
        {
            name: 'employeePickupMode',
            type: 'string',
            defaultValue: 'disabled',
            options: [
                {
                    value: 'disabled',
                    label: [
                        { languageCode: core_1.LanguageCode.zh_Hans, value: '未开通' },
                        { languageCode: core_1.LanguageCode.en, value: 'Disabled' },
                        { languageCode: core_1.LanguageCode.ja, value: '未設定' },
                        { languageCode: core_1.LanguageCode.ko, value: '미사용' },
                    ],
                },
                {
                    value: 'loose',
                    label: [
                        { languageCode: core_1.LanguageCode.zh_Hans, value: '宽松' },
                        { languageCode: core_1.LanguageCode.en, value: 'Loose' },
                        { languageCode: core_1.LanguageCode.ja, value: 'ルーズ' },
                        { languageCode: core_1.LanguageCode.ko, value: '느슨함' },
                    ],
                },
                {
                    value: 'strict',
                    label: [
                        { languageCode: core_1.LanguageCode.zh_Hans, value: '强制' },
                        { languageCode: core_1.LanguageCode.en, value: 'Strict' },
                        { languageCode: core_1.LanguageCode.ja, value: '厳格' },
                        { languageCode: core_1.LanguageCode.ko, value: '엄격함' },
                    ],
                },
            ],
            label: [
                { languageCode: core_1.LanguageCode.zh_Hans, value: '企业职工自提模式' },
                { languageCode: core_1.LanguageCode.en, value: 'Employee Pickup Mode' },
                { languageCode: core_1.LanguageCode.ja, value: '従業員受取モード' },
                { languageCode: core_1.LanguageCode.ko, value: '직원 수거 모드' },
            ],
        },
        {
            name: 'defaultLocation',
            type: 'struct',
            nullable: true,
            fields: [
                { name: 'lat', type: 'float' },
                { name: 'lng', type: 'float' },
            ],
            label: [
                { languageCode: core_1.LanguageCode.zh_Hans, value: '租户默认位置（经纬度兜底）' },
                { languageCode: core_1.LanguageCode.en, value: 'Tenant Default Location (lat/lng fallback)' },
                { languageCode: core_1.LanguageCode.ja, value: 'テナントデフォルト位置（緯度経度フォールバック）' },
                { languageCode: core_1.LanguageCode.ko, value: '테넌트 기본 위치(위도/경도 폴백)' },
            ],
        },
        {
            name: 'authConfig',
            type: 'struct',
            nullable: true,
            public: true,
            label: [{ languageCode: core_1.LanguageCode.zh_Hans, value: '租户登录方式配置' }],
            fields: [
                { name: 'enabledMethods', type: 'string', list: true },
                { name: 'overridesJson', type: 'text' },
                { name: 'ssoProvidersJson', type: 'text' },
            ],
        },
        {
            name: 'payConfig',
            type: 'struct',
            nullable: true,
            label: [{ languageCode: core_1.LanguageCode.zh_Hans, value: '租户支付配置' }],
            fields: [
                { name: 'alipayJson', type: 'text' },
                { name: 'wechatpayJson', type: 'text' },
                { name: 'douyinpayJson', type: 'text' },
            ],
        },
        {
            name: 'customDomains',
            type: 'string',
            list: true,
            nullable: true,
            public: true,
            label: [{ languageCode: core_1.LanguageCode.zh_Hans, value: '自定义域名' }],
        },
        {
            name: 'domain',
            type: 'string',
            nullable: true,
            label: [{ languageCode: core_1.LanguageCode.zh_Hans, value: '默认外网访问域名' }],
            description: [
                { languageCode: core_1.LanguageCode.zh_Hans, value: '租户默认对外访问域名（不含协议头），前端据此回源' },
            ],
        },
        {
            name: 'mapConfig',
            type: 'struct',
            nullable: true,
            public: false,
            label: [{ languageCode: core_1.LanguageCode.zh_Hans, value: '地图服务配置' }],
            fields: [
                { name: 'provider', type: 'string' },
                { name: 'apiKey', type: 'text' },
                { name: 'securityJsCode', type: 'text' },
            ],
        },
        {
            name: 'enabled',
            type: 'boolean',
            defaultValue: true,
            label: [{ languageCode: core_1.LanguageCode.zh_Hans, value: '租户启停' }],
        },
        {
            name: 'tenantNo',
            type: 'int',
            nullable: true,
            label: [{ languageCode: core_1.LanguageCode.zh_Hans, value: '租户序号' }],
        },
        {
            name: 'isOfficial',
            type: 'boolean',
            defaultValue: false,
            label: [{ languageCode: core_1.LanguageCode.zh_Hans, value: '官方自营' }],
        },
        {
            name: 'showTenantSwitch',
            type: 'boolean',
            defaultValue: false,
            nullable: false,
            public: true,
            label: [
                { languageCode: core_1.LanguageCode.zh_Hans, value: '显示顶部店铺切换' },
                { languageCode: core_1.LanguageCode.en, value: 'Show Tenant Switcher' },
            ],
            description: [
                {
                    languageCode: core_1.LanguageCode.zh_Hans,
                    value: '关闭后店铺首页不显示顶部租户切换条（默认关闭）',
                },
            ],
        },
        {
            name: 'showDiyGallery',
            type: 'boolean',
            defaultValue: false,
            nullable: false,
            public: true,
            label: [
                { languageCode: core_1.LanguageCode.zh_Hans, value: '显示作品广场入口' },
                { languageCode: core_1.LanguageCode.en, value: 'Show DIY Gallery Entry' },
            ],
            description: [
                {
                    languageCode: core_1.LanguageCode.zh_Hans,
                    value: '关闭后店铺首页不显示作品广场入口；页面本身仍可通过链接访问（默认关闭）',
                },
            ],
        },
        {
            name: 'shopName',
            type: 'string',
            nullable: true,
            label: [{ languageCode: core_1.LanguageCode.zh_Hans, value: '店铺名' }],
        },
        {
            name: 'servingCities',
            type: 'string',
            list: true,
            label: [{ languageCode: core_1.LanguageCode.zh_Hans, value: '服务城市（城市码）' }],
            description: [
                {
                    languageCode: core_1.LanguageCode.zh_Hans,
                    value: '该店铺服务城市的 6 位城市码（如吉林市 220200，取区县码前 4 位 + 00），用于公众号文字订购的城市匹配；留空则按配送范围推导',
                },
            ],
        },
        {
            name: 'minOrderAmount',
            type: 'int',
            nullable: true,
            label: [{ languageCode: core_1.LanguageCode.zh_Hans, value: '起送价（分）' }],
            description: [
                {
                    languageCode: core_1.LanguageCode.zh_Hans,
                    value: '公众号文字订购租户排序用；单位分（如 2000 = 20 元），未配置按 0 处理',
                },
            ],
        },
        {
            name: 'deliveryMinutes',
            type: 'int',
            nullable: true,
            label: [{ languageCode: core_1.LanguageCode.zh_Hans, value: '预计送达（分钟）' }],
            description: [
                {
                    languageCode: core_1.LanguageCode.zh_Hans,
                    value: '下单成功消息展示「约 X 分钟送达」；未配置则提示「门店会电话确认送达时间」',
                },
            ],
        },
        {
            name: 'shopIntro',
            type: 'string',
            nullable: true,
            label: [{ languageCode: core_1.LanguageCode.zh_Hans, value: '店铺简介/分享描述' }],
            description: [
                { languageCode: core_1.LanguageCode.zh_Hans, value: '首页/分享卡默认描述，未设置时前端回退默认话术' },
                { languageCode: core_1.LanguageCode.en, value: 'Default share description text' },
            ],
        },
        {
            name: 'rating',
            type: 'float',
            nullable: true,
            label: [
                { languageCode: core_1.LanguageCode.zh_Hans, value: '店铺评分' },
                { languageCode: core_1.LanguageCode.en, value: 'Shop Rating' },
            ],
            description: [
                { languageCode: core_1.LanguageCode.zh_Hans, value: '0-5 分，留空则平台不展示评分' },
                { languageCode: core_1.LanguageCode.en, value: '0-5 score; hidden when empty' },
            ],
        },
        {
            name: 'businessHours',
            type: 'string',
            nullable: true,
            label: [
                { languageCode: core_1.LanguageCode.zh_Hans, value: '营业时间' },
                { languageCode: core_1.LanguageCode.en, value: 'Business Hours' },
            ],
            description: [
                {
                    languageCode: core_1.LanguageCode.zh_Hans,
                    value: '如 09:00-21:00（支持跨天 18:00-02:00）；平台店铺卡片展示，留空不展示',
                },
                { languageCode: core_1.LanguageCode.en, value: 'e.g. 09:00-21:00; shown on platform shop cards' },
            ],
        },
        {
            name: 'merchantStatus',
            type: 'string',
            nullable: true,
            defaultValue: 'active',
            public: true,
            label: [
                { languageCode: core_1.LanguageCode.zh_Hans, value: '商户入驻状态' },
                { languageCode: core_1.LanguageCode.en, value: 'Merchant status' },
            ],
            description: [
                { languageCode: core_1.LanguageCode.zh_Hans, value: 'pending/active/disabled，第三方商户标识' },
            ],
        },
        {
            name: 'categoryMapping',
            type: 'struct',
            list: true,
            nullable: true,
            fields: [
                { name: 'tenantCategory', type: 'string' },
                { name: 'collectionId', type: 'string' },
            ],
            label: [{ languageCode: core_1.LanguageCode.zh_Hans, value: '租户分类→平台分类映射表' }],
        },
        {
            name: 'multilingualEnabled',
            type: 'boolean',
            defaultValue: false,
            label: [
                { languageCode: core_1.LanguageCode.zh_Hans, value: '商品多语言支持' },
                { languageCode: core_1.LanguageCode.en, value: 'Product Multilingual' },
            ],
        },
        {
            name: 'redeemCollectMode',
            type: 'string',
            defaultValue: 'optional',
            public: true,
            label: [
                { languageCode: core_1.LanguageCode.zh_Hans, value: '到店/货到付款收款确认模式（核销）' },
                { languageCode: core_1.LanguageCode.en, value: 'Pickup COD Collection Mode' },
            ],
            options: [
                {
                    value: 'optional',
                    label: [
                        { languageCode: core_1.LanguageCode.zh_Hans, value: '不强制（高亮提示待收款）' },
                        { languageCode: core_1.LanguageCode.en, value: 'Optional (highlight unpaid)' },
                    ],
                },
                {
                    value: 'force',
                    label: [
                        { languageCode: core_1.LanguageCode.zh_Hans, value: '强制（未确认收款不可核销）' },
                        { languageCode: core_1.LanguageCode.en, value: 'Force (require collect to claim)' },
                    ],
                },
            ],
        },
        {
            name: 'binMode',
            type: 'string',
            defaultValue: 'off',
            public: true,
            label: [
                { languageCode: core_1.LanguageCode.zh_Hans, value: '库位模式' },
                { languageCode: core_1.LanguageCode.en, value: 'Storage Bin Mode' },
            ],
            description: [
                {
                    languageCode: core_1.LanguageCode.zh_Hans,
                    value: 'off=关闭库位；zone=只用库区；bin=完整库位',
                },
                { languageCode: core_1.LanguageCode.en, value: 'off / zone / bin' },
            ],
            options: [
                {
                    value: 'off',
                    label: [
                        { languageCode: core_1.LanguageCode.zh_Hans, value: '关闭（不使用库位）' },
                        { languageCode: core_1.LanguageCode.en, value: 'Off' },
                    ],
                },
                {
                    value: 'zone',
                    label: [
                        { languageCode: core_1.LanguageCode.zh_Hans, value: '只用库区' },
                        { languageCode: core_1.LanguageCode.en, value: 'Zone only' },
                    ],
                },
                {
                    value: 'bin',
                    label: [
                        { languageCode: core_1.LanguageCode.zh_Hans, value: '完整库位（库区+库位）' },
                        { languageCode: core_1.LanguageCode.en, value: 'Full bins' },
                    ],
                },
            ],
        },
        {
            name: 'taxMode',
            type: 'string',
            defaultValue: 'inclusive',
            public: true,
            options: [
                { value: 'inclusive', label: [{ languageCode: core_1.LanguageCode.zh_Hans, value: '含税价' }, { languageCode: core_1.LanguageCode.en, value: 'Tax-inclusive' }] },
                { value: 'zero', label: [{ languageCode: core_1.LanguageCode.zh_Hans, value: '零税价' }, { languageCode: core_1.LanguageCode.en, value: 'Zero-tax' }] },
                { value: 'exclusive', label: [{ languageCode: core_1.LanguageCode.zh_Hans, value: '不含税价' }, { languageCode: core_1.LanguageCode.en, value: 'Tax-exclusive' }] },
            ],
            label: [
                { languageCode: core_1.LanguageCode.zh_Hans, value: '税率方式' },
                { languageCode: core_1.LanguageCode.en, value: 'Tax mode' },
            ],
            description: [
                { languageCode: core_1.LanguageCode.zh_Hans, value: 'inclusive=含税价(录入价即价内含税，结算拆税不额外加收)；zero=零税价(录入价即免税最终价)；exclusive=不含税价(录入价为净价，展示/结算按税率×1.13价税分离)。' },
                { languageCode: core_1.LanguageCode.en, value: 'inclusive=tax-inclusive display & settlement; zero=tax-free; exclusive=net price with 1.13 tax separation.' },
            ],
        },
        {
            name: 'physicalStockEnabled',
            type: 'boolean',
            defaultValue: false,
            label: [
                { languageCode: core_1.LanguageCode.zh_Hans, value: '开启物理库存' },
                { languageCode: core_1.LanguageCode.en, value: 'Enable Physical Stock' },
            ],
        },
        {
            name: 'shareImageUrl',
            type: 'string',
            nullable: true,
            label: [{ languageCode: core_1.LanguageCode.zh_Hans, value: '默认分享图 URL' }],
            description: [
                { languageCode: core_1.LanguageCode.zh_Hans, value: '商品无主图时微信转发使用此图；留空则前端回退内置默认图' },
            ],
        },
        {
            name: 'billPayStoreImage',
            type: 'string',
            nullable: true,
            label: [{ languageCode: core_1.LanguageCode.zh_Hans, value: '买单券门店照片 URL' }],
            description: [
                { languageCode: core_1.LanguageCode.zh_Hans, value: '买单券券卡门头图；建议 1:1、≥800×800；留空回退默认分享图 → 店铺 Logo → 店名首字插画' },
            ],
        },
        {
            name: 'basicConfig',
            type: 'struct',
            nullable: true,
            label: [{ languageCode: core_1.LanguageCode.zh_Hans, value: '租户基本配置' }],
            fields: [
                { name: 'tenantName', type: 'string' },
                { name: 'contactPhone', type: 'string' },
                { name: 'address', type: 'string' },
                { name: 'invoiceHeaderJson', type: 'text' },
                { name: 'serviceContactsJson', type: 'text' },
                { name: 'timeZoneId', type: 'string' },
            ],
        },
        {
            name: 'serviceNotifyConfig',
            type: 'struct',
            nullable: true,
            label: [{ languageCode: core_1.LanguageCode.zh_Hans, value: '租户客服与通知配置' }],
            fields: [
                { name: 'wecomEnabled', type: 'boolean' },
                { name: 'wecomAgentId', type: 'string' },
                { name: 'wecomCorpId', type: 'string' },
                { name: 'wecomCorpSecret', type: 'string' },
                { name: 'wechatPushEnabled', type: 'boolean' },
                { name: 'wechatPushTemplateJson', type: 'text' },
                { name: 'chatChannelEnabled', type: 'boolean' },
            ],
        },
        {
            name: 'multiLanguageConfig',
            type: 'struct',
            nullable: true,
            label: [{ languageCode: core_1.LanguageCode.zh_Hans, value: '租户多语言配置' }],
            fields: [
                { name: 'availableLanguageCodes', type: 'string', list: true },
                { name: 'defaultLanguageCode', type: 'string' },
                { name: 'translationWorkflowEnabled', type: 'boolean' },
                { name: 'operationalCopyJson', type: 'text' },
            ],
        },
        {
            name: 'industryType',
            type: 'string',
            nullable: true,
            public: true,
            label: [
                { languageCode: core_1.LanguageCode.zh_Hans, value: '行业类型' },
                { languageCode: core_1.LanguageCode.en, value: 'Industry Type' },
            ],
            description: [
                { languageCode: core_1.LanguageCode.zh_Hans, value: '预制行业清单；catering=餐饮，为外卖频道准入条件。仅平台管理员可改。' },
            ],
            options: [
                { value: 'catering', label: [{ languageCode: core_1.LanguageCode.zh_Hans, value: '餐饮' }, { languageCode: core_1.LanguageCode.en, value: 'Catering' }] },
                { value: 'retail', label: [{ languageCode: core_1.LanguageCode.zh_Hans, value: '零售商超' }, { languageCode: core_1.LanguageCode.en, value: 'Retail' }] },
                { value: 'fresh', label: [{ languageCode: core_1.LanguageCode.zh_Hans, value: '生鲜果蔬' }, { languageCode: core_1.LanguageCode.en, value: 'Fresh' }] },
                { value: 'service', label: [{ languageCode: core_1.LanguageCode.zh_Hans, value: '生活服务' }, { languageCode: core_1.LanguageCode.en, value: 'Services' }] },
                { value: 'hotel', label: [{ languageCode: core_1.LanguageCode.zh_Hans, value: '酒店民宿' }, { languageCode: core_1.LanguageCode.en, value: 'Hotel' }] },
                { value: 'entertainment', label: [{ languageCode: core_1.LanguageCode.zh_Hans, value: '休闲娱乐' }, { languageCode: core_1.LanguageCode.en, value: 'Entertainment' }] },
                { value: 'beauty', label: [{ languageCode: core_1.LanguageCode.zh_Hans, value: '美容美发' }, { languageCode: core_1.LanguageCode.en, value: 'Beauty' }] },
                { value: 'education', label: [{ languageCode: core_1.LanguageCode.zh_Hans, value: '教培' }, { languageCode: core_1.LanguageCode.en, value: 'Education' }] },
                { value: 'other', label: [{ languageCode: core_1.LanguageCode.zh_Hans, value: '其他' }, { languageCode: core_1.LanguageCode.en, value: 'Other' }] },
            ],
        },
        {
            name: 'storefrontMode',
            type: 'string',
            nullable: true,
            public: true,
            label: [
                { languageCode: core_1.LanguageCode.zh_Hans, value: '店面模式' },
                { languageCode: core_1.LanguageCode.en, value: 'Storefront Mode' },
            ],
            description: [
                { languageCode: core_1.LanguageCode.zh_Hans, value: 'normal=普通商城（默认）；coupon=券店（整店只卖买单券，nshop 首页/导航/路由随之切换）；billpay=代买单服务店（t3，委托单模式）。仅平台管理员可改。' },
            ],
            options: [
                { value: 'normal', label: [{ languageCode: core_1.LanguageCode.zh_Hans, value: '普通商城' }, { languageCode: core_1.LanguageCode.en, value: 'Normal' }] },
                { value: 'coupon', label: [{ languageCode: core_1.LanguageCode.zh_Hans, value: '券店（只卖买单券）' }, { languageCode: core_1.LanguageCode.en, value: 'Coupon store' }] },
                { value: 'billpay', label: [{ languageCode: core_1.LanguageCode.zh_Hans, value: '代买单服务店' }, { languageCode: core_1.LanguageCode.en, value: 'Bill pay store' }] },
            ],
        },
        {
            name: 'storefrontHomeLayout',
            type: 'string',
            nullable: true,
            public: true,
            label: [
                { languageCode: core_1.LanguageCode.zh_Hans, value: '券店首页版式' },
                { languageCode: core_1.LanguageCode.en, value: 'Coupon Store Home Layout' },
            ],
            description: [
                { languageCode: core_1.LanguageCode.zh_Hans, value: '仅 storefrontMode=coupon 时生效：floors=楼层导购（默认）；grid=券卡宫格。' },
            ],
            options: [
                { value: 'floors', label: [{ languageCode: core_1.LanguageCode.zh_Hans, value: '楼层导购' }, { languageCode: core_1.LanguageCode.en, value: 'Floors' }] },
                { value: 'grid', label: [{ languageCode: core_1.LanguageCode.zh_Hans, value: '券卡宫格' }, { languageCode: core_1.LanguageCode.en, value: 'Grid' }] },
            ],
        },
        {
            name: 'couponFloorGroups',
            type: 'string',
            nullable: true,
            public: true,
            label: [
                { languageCode: core_1.LanguageCode.zh_Hans, value: '券店楼层分组' },
                { languageCode: core_1.LanguageCode.en, value: 'Coupon Store Floor Groups' },
            ],
            description: [
                { languageCode: core_1.LanguageCode.zh_Hans, value: '仅 storefrontMode=coupon 时生效。JSON 数组：[{"key":"food","title":{"zh-CN":"美食","en":"Food"}}]。券超 20 张且券模板已配 category 时按此配置分组楼层（顺序=配置顺序，未命中归「更多」）；否则按券类型自动分组。' },
            ],
        },
        {
            name: 'deliveryFee',
            type: 'int',
            nullable: true,
            label: [{ languageCode: core_1.LanguageCode.zh_Hans, value: '基础配送费（分）' }],
            description: [{
                    languageCode: core_1.LanguageCode.zh_Hans,
                    value: '平台首页展示用，单位分；0 表示免配送费。校园配送配置保存时自动同步。',
                }],
        },
        {
            name: 'freeShippingThreshold',
            type: 'int',
            nullable: true,
            label: [{ languageCode: core_1.LanguageCode.zh_Hans, value: '免配送门槛（分）' }],
            description: [{
                    languageCode: core_1.LanguageCode.zh_Hans,
                    value: '满该金额免配送费，单位分；为空表示未配置。',
                }],
        },
        {
            name: 'serviceRadiusMeters',
            type: 'int',
            nullable: true,
            label: [{ languageCode: core_1.LanguageCode.zh_Hans, value: '配送半径（米）' }],
            description: [{
                    languageCode: core_1.LanguageCode.zh_Hans,
                    value: '平台首页按该半径判定是否可配送；为空表示不限范围。',
                }],
        },
        {
            name: 'monthlySales',
            type: 'int',
            nullable: true,
            label: [{ languageCode: core_1.LanguageCode.zh_Hans, value: '月售（单）' }],
            description: [{
                    languageCode: core_1.LanguageCode.zh_Hans,
                    value: '近 30 天订单数；餐饮优先使用 waimaiMonthlySales。',
                }],
        },
    ],
};
//# sourceMappingURL=tenant-channel-custom-fields.js.map