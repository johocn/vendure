import { DeepPartial, ID, VendureEntity } from '@vendure/core';
/**
 * 商户取货店铺坐标（多商户）：同一渠道（校园/店铺）下可有多个商户档口，
 * 商品通过 Product.customFields.campusStoreId 归属店铺，下单时把店铺坐标快照到订单。
 * 与校园渠道级兜底坐标 campus_fulfillment_config.storeLat/storeLng 并存：
 * 订单解析优先级 = 商品归属店铺 → 渠道默认店铺 → 渠道兜底坐标。
 */
export declare class CampusMerchantStore extends VendureEntity {
    [key: string]: any;
    channelId: ID;
    name: string;
    address: string | null;
    phone: string | null;
    /** 取货点坐标（gcj02，与骑手导航同坐标系） */
    lat: number;
    lng: number;
    /** 渠道默认店铺：同一渠道最多一个（服务层保证，另有部分唯一索引兜底） */
    isDefault: boolean;
    enabled: boolean;
    constructor(input?: DeepPartial<CampusMerchantStore>);
}
