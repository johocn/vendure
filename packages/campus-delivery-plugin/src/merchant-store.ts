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

export const MULTI_STORE_CART_MESSAGE = '购物车包含多个店铺的商品，请分店铺下单';

const EMPTY_SNAPSHOT: OrderStoreSnapshot = {
    storeId: null,
    storeName: null,
    storeAddress: null,
    storePhone: null,
    storeLat: null,
    storeLng: null,
};

/** 同时兼容 pg 驱动两种返回形态：[rows, count] 或 rows */
function rowsOf<T = any>(raw: any): T[] {
    if (Array.isArray(raw) && raw.length && Array.isArray(raw[0])) return raw[0] as T[];
    return Array.isArray(raw) ? (raw as T[]) : [];
}

function toFiniteNumber(v: unknown): number | null {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
}

let warnedStoreTableMissing = false;

async function safeStoreQuery(db: any, sql: string, params: any[]): Promise<any[]> {
    try {
        return rowsOf(await db.query(sql, params));
    } catch (e: any) {
        // 迁移未完成/表或列不存在时不阻断下单：退回渠道兜底坐标，仅首次打日志
        if (!warnedStoreTableMissing) {
            warnedStoreTableMissing = true;
            // eslint-disable-next-line no-console
            console.warn('[campus-merchant-store] 店铺坐标查询失败，暂时回退渠道配置坐标:', e?.message ?? e);
        }
        return [];
    }
}

function rowToSnapshot(row: any): OrderStoreSnapshot {
    return {
        storeId: row.id == null ? null : String(row.id),
        storeName: row.storeName ?? row.name ?? null,
        storeAddress: row.address ?? null,
        storePhone: row.phone ?? null,
        storeLat: toFiniteNumber(row.lat),
        storeLng: toFiniteNumber(row.lng),
    };
}

/** 订单商品命中的店铺 ID（去重，忽略空值与已删除商品） */
export async function findOrderProductStoreIds(db: any, orderId: number): Promise<string[]> {
    const rows = await safeStoreQuery(
        db,
        'SELECT DISTINCT TRIM(p."customFieldsCampusstoreid") AS "storeId" '
        + 'FROM order_line ol '
        + 'JOIN product_variant pv ON pv.id = ol."productVariantId" '
        + 'JOIN product p ON p.id = pv."productId" '
        + 'WHERE ol."orderId" = $1 AND p."customFieldsCampusstoreid" IS NOT NULL '
        + 'AND TRIM(p."customFieldsCampusstoreid") <> \'\'',
        [orderId],
    );
    return Array.from(new Set(rows.map(r => String(r.storeId ?? '').trim()).filter(Boolean)));
}

async function findStoreById(db: any, channelId: number, storeId: number): Promise<OrderStoreSnapshot | null> {
    const rows = await safeStoreQuery(
        db,
        'SELECT id, name, address, phone, lat, lng FROM campus_merchant_store '
        + 'WHERE id = $1 AND "channelId" = $2 AND enabled = true LIMIT 1',
        [storeId, channelId],
    );
    return rows.length ? rowToSnapshot(rows[0]) : null;
}

async function findDefaultStore(db: any, channelId: number): Promise<OrderStoreSnapshot | null> {
    const rows = await safeStoreQuery(
        db,
        'SELECT id, name, address, phone, lat, lng FROM campus_merchant_store '
        + 'WHERE "channelId" = $1 AND enabled = true ORDER BY "isDefault" DESC, id ASC LIMIT 1',
        [channelId],
    );
    return rows.length ? rowToSnapshot(rows[0]) : null;
}

async function findChannelFallbackStore(db: any, channelId: number): Promise<OrderStoreSnapshot | null> {
    const rows = rowsOf(await db.query(
        'SELECT "storeAddress", "storePhone", "storeLat", "storeLng" '
        + 'FROM campus_fulfillment_config WHERE "channelId" = $1 LIMIT 1',
        [channelId],
    ));
    const row = rows[0];
    if (!row) return null;
    const lat = toFiniteNumber(row.storeLat);
    const lng = toFiniteNumber(row.storeLng);
    if (lat == null && lng == null && !row.storeAddress && !row.storePhone) return null;
    return {
        ...EMPTY_SNAPSHOT,
        storeAddress: row.storeAddress ?? null,
        storePhone: row.storePhone ?? null,
        storeLat: lat,
        storeLng: lng,
    };
}

/** 解析订单应使用的店铺快照（不写库） */
export async function resolveOrderStoreSnapshot(
    db: any,
    channelId: number,
    orderId: number,
): Promise<OrderStoreResolution> {
    const storeIds = await findOrderProductStoreIds(db, orderId);
    if (storeIds.length > 1) {
        return { snapshot: { ...EMPTY_SNAPSHOT }, conflictStoreIds: storeIds, source: 'none' };
    }
    if (storeIds.length === 1) {
        const store = await findStoreById(db, channelId, Number(storeIds[0]));
        if (store) return { snapshot: store, conflictStoreIds: [], source: 'product' };
    }
    const fallbackStore = await findDefaultStore(db, channelId);
    if (fallbackStore) {
        return { snapshot: fallbackStore, conflictStoreIds: [], source: 'default' };
    }
    const channelStore = await findChannelFallbackStore(db, channelId);
    if (channelStore) {
        return { snapshot: channelStore, conflictStoreIds: [], source: 'channel_config' };
    }
    return { snapshot: { ...EMPTY_SNAPSHOT }, conflictStoreIds: [], source: 'none' };
}

/** 把店铺快照写入订单自定义字段列（生产 synchronize=false，列由 p48 迁移补齐） */
export async function writeOrderStoreSnapshot(
    db: any,
    orderId: number,
    snapshot: OrderStoreSnapshot,
): Promise<void> {
    await db.query(
        'UPDATE "order" SET '
        + '"customFieldsStoreid" = $2, "customFieldsStorename" = $3, "customFieldsStoreaddress" = $4, '
        + '"customFieldsStorephone" = $5, "customFieldsStorelat" = $6, "customFieldsStorelng" = $7 '
        + 'WHERE id = $1',
        [
            orderId,
            snapshot.storeId,
            snapshot.storeName,
            snapshot.storeAddress,
            snapshot.storePhone,
            snapshot.storeLat,
            snapshot.storeLng,
        ],
    );
}
