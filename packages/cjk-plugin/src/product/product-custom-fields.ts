import { CustomFields, LanguageCode } from '@vendure/core';

/** 商品类型：实体/虚拟/服务。首期纯标记（落库+表单+详情标签），不联动结算/运费/库存/外卖过滤。 */
export const productTypeCustomFields: CustomFields = {
    Product: [
        {
            name: 'productType',
            type: 'string',
            defaultValue: 'physical',
            public: true,
            label: [
                { languageCode: LanguageCode.zh_Hans, value: '商品类型' },
                { languageCode: LanguageCode.en, value: 'Product Type' },
            ],
            description: [
                { languageCode: LanguageCode.zh_Hans, value: 'physical=实体商品（默认）；virtual=虚拟商品；service=服务商品。' },
            ],
            options: [
                { value: 'physical', label: [{ languageCode: LanguageCode.zh_Hans, value: '实体商品' }, { languageCode: LanguageCode.en, value: 'Physical' }] },
                { value: 'virtual', label: [{ languageCode: LanguageCode.zh_Hans, value: '虚拟商品' }, { languageCode: LanguageCode.en, value: 'Virtual' }] },
                { value: 'service', label: [{ languageCode: LanguageCode.zh_Hans, value: '服务商品' }, { languageCode: LanguageCode.en, value: 'Service' }] },
            ],
        },
        {
            // 平台首页店铺卡「推荐商品」人工精选开关（未勾选时按近 30 天销量自动补足）
            name: 'homeRecommend',
            type: 'boolean',
            defaultValue: false,
            public: true,
            label: [
                { languageCode: LanguageCode.zh_Hans, value: '首页推荐' },
                { languageCode: LanguageCode.en, value: 'Home Recommended' },
            ],
            description: [
                { languageCode: LanguageCode.zh_Hans, value: '勾选后优先展示在平台首页店铺卡的商品推荐位。' },
            ],
        },
        {
            // 人工精选排序权重：越大越靠前（仅对勾选「首页推荐」的商品生效）
            name: 'homeRecommendSort',
            type: 'int',
            defaultValue: 0,
            public: true,
            label: [
                { languageCode: LanguageCode.zh_Hans, value: '首页推荐排序' },
                { languageCode: LanguageCode.en, value: 'Home Recommend Sort' },
            ],
            description: [
                { languageCode: LanguageCode.zh_Hans, value: '数值越大越靠前，默认 0。' },
            ],
        },
    ],
};
