import { describe, expect, it, vi } from 'vitest';
import {
    findOrderProductStoreIds,
    MULTI_STORE_CART_MESSAGE,
    resolveOrderStoreSnapshot,
    writeOrderStoreSnapshot,
} from './merchant-store';

function makeDb(handlers: {
    storeIds?: string[];
    storeById?: any;
    defaultStore?: any;
    cfg?: any;
}): { query: ReturnType<typeof vi.fn> } {
    return {
        query: vi.fn(async (sql: string) => {
            if (sql.includes('customFieldsCampusstoreid')) {
                return (handlers.storeIds ?? []).map(storeId => ({ storeId }));
            }
            if (sql.includes('WHERE id = $1 AND "channelId" = $2')) {
                return handlers.storeById ? [handlers.storeById] : [];
            }
            if (sql.includes('ORDER BY "isDefault" DESC')) {
                return handlers.defaultStore ? [handlers.defaultStore] : [];
            }
            if (sql.includes('FROM campus_fulfillment_config')) {
                return handlers.cfg ? [handlers.cfg] : [];
            }
            return [];
        }),
    };
}

const productStore = {
    id: 7, name: '二食堂 3 号档口', address: '二食堂 3 楼', phone: '13800000001', lat: 30.31, lng: 120.35,
};

describe('merchant-store 店铺快照解析（多商户 p48）', () => {
    it('商品归属店铺优先，快照使用店铺坐标', async () => {
        const db = makeDb({ storeIds: ['7'], storeById: productStore, defaultStore: { id: 9, name: '默认店', lat: 1, lng: 2 } });
        const res = await resolveOrderStoreSnapshot(db, 22, 100);
        expect(res.conflictStoreIds).toEqual([]);
        expect(res.source).toBe('product');
        expect(res.snapshot).toMatchObject({
            storeId: '7', storeName: '二食堂 3 号档口', storeAddress: '二食堂 3 楼', storePhone: '13800000001', storeLat: 30.31, storeLng: 120.35,
        });
    });

    it('未归属商品回退渠道默认店铺', async () => {
        const db = makeDb({ storeIds: [], defaultStore: { id: 9, name: '默认店', address: '东门', lat: 30.1, lng: 120.1 } });
        const res = await resolveOrderStoreSnapshot(db, 22, 100);
        expect(res.source).toBe('default');
        expect(res.snapshot.storeId).toBe('9');
        expect(res.snapshot.storeName).toBe('默认店');
    });

    it('无店铺时回退渠道兜底坐标（storeId 为空）', async () => {
        const db = makeDb({ storeIds: [], cfg: { storeAddress: '老取货点', storePhone: '139', storeLat: 30.2, storeLng: 120.2 } });
        const res = await resolveOrderStoreSnapshot(db, 22, 100);
        expect(res.source).toBe('channel_config');
        expect(res.snapshot).toMatchObject({
            storeId: null, storeName: null, storeAddress: '老取货点', storePhone: '139', storeLat: 30.2, storeLng: 120.2,
        });
    });

    it('商品跨多个店铺 → 返回冲突店铺 ID，由下单流程拦截', async () => {
        const db = makeDb({ storeIds: ['7', '8'] });
        const res = await resolveOrderStoreSnapshot(db, 22, 100);
        expect(res.conflictStoreIds).toEqual(['7', '8']);
        expect(MULTI_STORE_CART_MESSAGE).toContain('分店铺下单');
    });

    it('商品归属店铺已停用/删除 → 回退默认店铺', async () => {
        const db = makeDb({
            storeIds: ['7'],
            storeById: null,
            defaultStore: { id: 9, name: '默认店', lat: 30.1, lng: 120.1 },
        });
        const res = await resolveOrderStoreSnapshot(db, 22, 100);
        expect(res.source).toBe('default');
        expect(res.snapshot.storeId).toBe('9');
    });

    it('店铺表不可用时不阻断下单，回退渠道兜底坐标', async () => {
        const db = {
            query: vi.fn(async (sql: string) => {
                if (sql.includes('customFieldsCampusstoreid')) throw new Error('relation "campus_merchant_store" does not exist');
                if (sql.includes('FROM campus_fulfillment_config')) {
                    return [{ storeAddress: '老取货点', storePhone: null, storeLat: 30.2, storeLng: 120.2 }];
                }
                throw new Error('relation "campus_merchant_store" does not exist');
            }),
        };
        const res = await resolveOrderStoreSnapshot(db, 22, 100);
        expect(res.conflictStoreIds).toEqual([]);
        expect(res.source).toBe('channel_config');
        expect(res.snapshot.storeLat).toBe(30.2);
    });
});

describe('findOrderProductStoreIds', () => {
    it('去重并忽略空值', async () => {
        const db = makeDb({ storeIds: ['7', '7', ' ', '8'] });
        await expect(findOrderProductStoreIds(db, 100)).resolves.toEqual(['7', '8']);
    });
});

describe('writeOrderStoreSnapshot', () => {
    it('写入订单店铺快照列', async () => {
        const query = vi.fn().mockResolvedValue([]);
        await writeOrderStoreSnapshot({ query }, 100, {
            storeId: '7', storeName: '档口', storeAddress: '3 楼', storePhone: '139', storeLat: 30.3, storeLng: 120.3,
        });
        const [sql, params] = query.mock.calls[0];
        expect(sql).toContain('"customFieldsStoreid"');
        expect(sql).toContain('"customFieldsStorelat"');
        expect(params).toEqual([100, '7', '档口', '3 楼', '139', 30.3, 120.3]);
    });
});
