/**
 * 商户店铺坐标解析（多商户）：
 * 订单取货点按「订单商品的归属店铺 → 渠道默认店铺 → 渠道兜底坐标」解析，
 * 并在进入支付前写入订单自定义字段快照，后续骑手导航/客服/对账均读快照，
 * 避免运营改店铺坐标后历史订单的取货点被漂移。
 *
 * 这里刻意不依赖 Nest 容器（只用 rawConnection 的 query），
 * 便于 order-gate.process 在订单状态过渡事务内直接调用。
 */
export interface OrderStoreSnapshot {
    storeId: string | null;
    storeName: string | null;
    storeAddress: string | null;
    storePhone: string | null;
    storeLat: number | null;
    storeLng: number | null;
}
export interface OrderStoreResolution {
    snapshot: OrderStoreSnapshot;
    /** 订单商品命中多个店铺时为这些店铺 ID；非空表示跨店购物车，应由调用方拦截 */
    conflictStoreIds: string[];
    source: 'product' | 'default' | 'channel_config' | 'none';
}
export declare const MULTI_STORE_CART_MESSAGE = "\u8D2D\u7269\u8F66\u5305\u542B\u591A\u4E2A\u5E97\u94FA\u7684\u5546\u54C1\uFF0C\u8BF7\u5206\u5E97\u94FA\u4E0B\u5355";
/** 订单商品命中的店铺 ID（去重，忽略空值与已删除商品） */
export declare function findOrderProductStoreIds(db: any, orderId: number): Promise<string[]>;
/** 解析订单应使用的店铺快照（不写库） */
export declare function resolveOrderStoreSnapshot(db: any, channelId: number, orderId: number): Promise<OrderStoreResolution>;
/** 把店铺快照写入订单自定义字段列（生产 synchronize=false，列由 p48 迁移补齐） */
export declare function writeOrderStoreSnapshot(db: any, orderId: number, snapshot: OrderStoreSnapshot): Promise<void>;
