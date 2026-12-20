"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.subscribeMessageChannelCustomFields = void 0;
const core_1 = require("@vendure/core");
exports.subscribeMessageChannelCustomFields = {
    Channel: [
        {
            name: 'orderPaidTemplateId',
            type: 'string',
            nullable: true,
            label: [{ languageCode: core_1.LanguageCode.zh_Hans, value: '订单付款通知模板 ID' }],
        },
        {
            name: 'orderShippedTemplateId',
            type: 'string',
            nullable: true,
            label: [{ languageCode: core_1.LanguageCode.zh_Hans, value: '订单发货通知模板 ID' }],
        },
        {
            name: 'orderDeliveredTemplateId',
            type: 'string',
            nullable: true,
            label: [{ languageCode: core_1.LanguageCode.zh_Hans, value: '订单签收通知模板 ID' }],
        },
        {
            name: 'orderRefundedTemplateId',
            type: 'string',
            nullable: true,
            label: [{ languageCode: core_1.LanguageCode.zh_Hans, value: '订单退款通知模板 ID' }],
        },
        {
            name: 'riderLocationTemplateId',
            type: 'string',
            nullable: true,
            label: [{ languageCode: core_1.LanguageCode.zh_Hans, value: '骑手位置提醒模板 ID（一次性订阅）' }],
        },
        {
            name: 'riderLocationFieldKeys',
            type: 'string',
            nullable: true,
            label: [
                {
                    languageCode: core_1.LanguageCode.zh_Hans,
                    value: '骑手位置模板字段（逗号分隔，默认 content；配 2 个则为「配送状态,时间」）',
                },
            ],
        },
        {
            name: 'riderLocationUrlTemplate',
            type: 'string',
            nullable: true,
            label: [
                {
                    languageCode: core_1.LanguageCode.zh_Hans,
                    value: '骑手位置提醒跳转地址（{code} 会替换成订单号，如 https://www.lindabang.cn/waimai/#/pkg-order/pages/rider-tracking?code={code}）',
                },
            ],
        },
        {
            name: 'subscribeMessagePage',
            type: 'string',
            nullable: true,
            label: [{ languageCode: core_1.LanguageCode.zh_Hans, value: '订阅消息跳转小程序页面' }],
        },
        {
            name: 'subscribeMessageMiniprogramState',
            type: 'string',
            nullable: true,
            label: [{ languageCode: core_1.LanguageCode.zh_Hans, value: '小程序版本(developer/trial/formal)' }],
        },
    ],
};
//# sourceMappingURL=channel-custom-fields.js.map