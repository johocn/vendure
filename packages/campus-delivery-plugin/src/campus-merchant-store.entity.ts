import { Column, Entity, Index } from 'typeorm';
import { DeepPartial, ID, VendureEntity } from '@vendure/core';

/**
 * 商户取货店铺坐标（多商户）：同一渠道（校园/店铺）下可有多个商户档口，
 * 商品通过 Product.customFields.campusStoreId 归属店铺，下单时把店铺坐标快照到订单。
 * 与校园渠道级兜底坐标 campus_fulfillment_config.storeLat/storeLng 并存：
 * 订单解析优先级 = 商品归属店铺 → 渠道默认店铺 → 渠道兜底坐标。
 */
@Entity()
@Index('IDX_campus_merchant_store_channel', ['channelId'])
// 每渠道最多一个默认店铺。声明在元数据里（含 where）是为了让启动期 schema diff 认为
// 库里这条部分唯一索引已登记，避免每次启动报「未登记差异：DROP INDEX」。
@Index('IDX_campus_merchant_store_default', ['channelId'], { unique: true, where: '"isDefault" = true' })
export class CampusMerchantStore extends VendureEntity {
    [key: string]: any;

    @Column('int') channelId: ID;
    @Column({ type: 'varchar', length: 64 }) name: string;
    @Column({ type: 'varchar', length: 255, nullable: true }) address: string | null;
    @Column({ type: 'varchar', length: 32, nullable: true }) phone: string | null;
    /** 取货点坐标（gcj02，与骑手导航同坐标系） */
    @Column({ type: 'float' }) lat: number;
    @Column({ type: 'float' }) lng: number;
    /** 渠道默认店铺：同一渠道最多一个（服务层保证，另有部分唯一索引兜底） */
    @Column({ default: false }) isDefault: boolean;
    @Column({ default: true }) enabled: boolean;

    constructor(input?: DeepPartial<CampusMerchantStore>) {
        super(input);
    }
}
