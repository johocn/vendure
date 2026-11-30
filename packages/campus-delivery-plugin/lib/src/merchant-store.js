"use strict";
/**
 * 商户店铺坐标解析（多商户）：
 * 订单取货点按「订单商品的归属店铺 → 渠道默认店铺 → 渠道兜底坐标」解析，
 * 并在进入支付前写入订单自定义字段快照，后续骑手导航/客服/对账均读快照，
 * 避免运营改店铺坐标后历史订单的取货点被漂移。
 *
 * 这里刻意不依赖 Nest 容器（只用 rawConnection 的 query），
 * 便于 order-gate.process 在订单状态过渡事务内直接调用。
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.MULTI_STORE_CART_MESSAGE = void 0;
exports.findOrderProductStoreIds = findOrderProductStoreIds;
exports.resolveOrderStoreSnapshot = resolveOrderStoreSnapshot;
exports.writeOrderStoreSnapshot = writeOrderStoreSnapshot;
exports.MULTI_STORE_CART_MESSAGE = '购物车包含多个店铺的商品，请分店铺下单';
const EMPTY_SNAPSHOT = {
    storeId: null,
    storeName: null,
    storeAddress: null,
    storePhone: null,
    storeLat: null,
    storeLng: null,
};
/** 同时兼容 pg 驱动两种返回形态：[rows, count] 或 rows */
function rowsOf(raw) {
    if (Array.isArray(raw) && raw.length && Array.isArray(raw[0]))
        return raw[0];
    return Array.isArray(raw) ? raw : [];
}
function toFiniteNumber(v) {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
}
let warnedStoreTableMissing = false;
async function safeStoreQuery(db, sql, params) {
    var _a;
    try {
        return rowsOf(await db.query(sql, params));
    }
    catch (e) {
        // 迁移未完成/表或列不存在时不阻断下单：退回渠道兜底坐标，仅首次打日志
        if (!warnedStoreTableMissing) {
            warnedStoreTableMissing = true;
            // eslint-disable-next-line no-console
            console.warn('[campus-merchant-store] 店铺坐标查询失败，暂时回退渠道配置坐标:', (_a = e === null || e === void 0 ? void 0 : e.message) !== null && _a !== void 0 ? _a : e);
        }
        return [];
    }
}
function rowToSnapshot(row) {
    var _a, _b, _c, _d;
    return {
        storeId: row.id == null ? null : String(row.id),
        storeName: (_b = (_a = row.storeName) !== null && _a !== void 0 ? _a : row.name) !== null && _b !== void 0 ? _b : null,
        storeAddress: (_c = row.address) !== null && _c !== void 0 ? _c : null,
        storePhone: (_d = row.phone) !== null && _d !== void 0 ? _d : null,
        storeLat: toFiniteNumber(row.lat),
        storeLng: toFiniteNumber(row.lng),
    };
}
/** 订单商品命中的店铺 ID（去重，忽略空值与已删除商品） */
async function findOrderProductStoreIds(db, orderId) {
    const rows = await safeStoreQuery(db, 'SELECT DISTINCT TRIM(p."customFieldsCampusstoreid") AS "storeId" '
        + 'FROM order_line ol '
        + 'JOIN product_variant pv ON pv.id = ol."productVariantId" '
        + 'JOIN product p ON p.id = pv."productId" '
        + 'WHERE ol."orderId" = $1 AND p."customFieldsCampusstoreid" IS NOT NULL '
        + 'AND TRIM(p."customFieldsCampusstoreid") <> \'\'', [orderId]);
    return Array.from(new Set(rows.map(r => { var _a; return String((_a = r.storeId) !== null && _a !== void 0 ? _a : '').trim(); }).filter(Boolean)));
}
async function findStoreById(db, channelId, storeId) {
    const rows = await safeStoreQuery(db, 'SELECT id, name, address, phone, lat, lng FROM campus_merchant_store '
        + 'WHERE id = $1 AND "channelId" = $2 AND enabled = true LIMIT 1', [storeId, channelId]);
    return rows.length ? rowToSnapshot(rows[0]) : null;
}
async function findDefaultStore(db, channelId) {
    const rows = await safeStoreQuery(db, 'SELECT id, name, address, phone, lat, lng FROM campus_merchant_store '
        + 'WHERE "channelId" = $1 AND enabled = true ORDER BY "isDefault" DESC, id ASC LIMIT 1', [channelId]);
    return rows.length ? rowToSnapshot(rows[0]) : null;
}
async function findChannelFallbackStore(db, channelId) {
    var _a, _b;
    const rows = rowsOf(await db.query('SELECT "storeAddress", "storePhone", "storeLat", "storeLng" '
        + 'FROM campus_fulfillment_config WHERE "channelId" = $1 LIMIT 1', [channelId]));
    const row = rows[0];
    if (!row)
        return null;
    const lat = toFiniteNumber(row.storeLat);
    const lng = toFiniteNumber(row.storeLng);
    if (lat == null && lng == null && !row.storeAddress && !row.storePhone)
        return null;
    return Object.assign(Object.assign({}, EMPTY_SNAPSHOT), { storeAddress: (_a = row.storeAddress) !== null && _a !== void 0 ? _a : null, storePhone: (_b = row.storePhone) !== null && _b !== void 0 ? _b : null, storeLat: lat, storeLng: lng });
}
/** 解析订单应使用的店铺快照（不写库） */
async function resolveOrderStoreSnapshot(db, channelId, orderId) {
    const storeIds = await findOrderProductStoreIds(db, orderId);
    if (storeIds.length > 1) {
        return { snapshot: Object.assign({}, EMPTY_SNAPSHOT), conflictStoreIds: storeIds, source: 'none' };
    }
    if (storeIds.length === 1) {
        const store = await findStoreById(db, channelId, Number(storeIds[0]));
        if (store)
            return { snapshot: store, conflictStoreIds: [], source: 'product' };
    }
    const fallbackStore = await findDefaultStore(db, channelId);
    if (fallbackStore) {
        return { snapshot: fallbackStore, conflictStoreIds: [], source: 'default' };
    }
    const channelStore = await findChannelFallbackStore(db, channelId);
    if (channelStore) {
        return { snapshot: channelStore, conflictStoreIds: [], source: 'channel_config' };
    }
    return { snapshot: Object.assign({}, EMPTY_SNAPSHOT), conflictStoreIds: [], source: 'none' };
}
/** 把店铺快照写入订单自定义字段列（生产 synchronize=false，列由 p48 迁移补齐） */
async function writeOrderStoreSnapshot(db, orderId, snapshot) {
    await db.query('UPDATE "order" SET '
        + '"customFieldsStoreid" = $2, "customFieldsStorename" = $3, "customFieldsStoreaddress" = $4, '
        + '"customFieldsStorephone" = $5, "customFieldsStorelat" = $6, "customFieldsStorelng" = $7 '
        + 'WHERE id = $1', [
        orderId,
        snapshot.storeId,
        snapshot.storeName,
        snapshot.storeAddress,
        snapshot.storePhone,
        snapshot.storeLat,
        snapshot.storeLng,
    ]);
}
//# sourceMappingURL=merchant-store.js.map