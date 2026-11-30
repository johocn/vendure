import { ID, RequestContext, TransactionalConnection } from '@vendure/core';
import { CampusMerchantStore } from './campus-merchant-store.entity';
export interface MerchantStoreInput {
    name?: string | null;
    address?: string | null;
    phone?: string | null;
    lat?: number | null;
    lng?: number | null;
    isDefault?: boolean | null;
    enabled?: boolean | null;
}
/**
 * 商户取货店铺坐标管理（多商户，p48）。
 * 一个渠道下可维护多个店铺，默认店铺用 isDefault 标记；下单快照优先级见 merchant-store.ts。
 */
export declare class CampusMerchantStoreService {
    private connection;
    constructor(connection: TransactionalConnection);
    list(ctx: RequestContext, channelId: number): Promise<CampusMerchantStore[]>;
    create(ctx: RequestContext, channelId: number, input: MerchantStoreInput): Promise<any>;
    update(ctx: RequestContext, id: ID, channelId: number, input: MerchantStoreInput): Promise<{
        [x: string]: any;
        channelId: ID;
        name: string;
        address: string | null;
        phone: string | null;
        lat: number;
        lng: number;
        isDefault: boolean;
        enabled: boolean;
        id: ID;
        createdAt: Date;
        updatedAt: Date;
    }>;
    remove(ctx: RequestContext, id: ID, channelId: number): Promise<{
        ok: boolean;
    }>;
    /** 商家侧：当前渠道的店铺列表（商品归属选择用，含停用项） */
    listForMerchant(ctx: RequestContext): Promise<CampusMerchantStore[]>;
    /** 商品归属店铺：null/'' = 跟随渠道默认店铺 */
    setProductStore(ctx: RequestContext, productId: ID, storeId: ID | null): Promise<{
        ok: boolean;
        storeId: string | null;
    }>;
}
