import { ID, RequestContext } from '@vendure/core';
import { CampusConfigService } from './campus-config.service';
import { CampusMerchantStoreService } from './campus-merchant-store.service';
import { ErrandService } from './errand.service';
import { MerchantAdminService } from './merchant-admin.service';
import { ShippingProfileEnsureService } from './shipping-profile-ensure.service';
import { WaimaiStoreService } from './waimai-store.service';
export declare class CampusConfigAdminResolver {
    private config;
    private errand;
    private stores;
    private profileEnsure;
    private merchant;
    private merchantStores;
    constructor(config: CampusConfigService, errand: ErrandService, stores: WaimaiStoreService, profileEnsure: ShippingProfileEnsureService, merchant: MerchantAdminService, merchantStores: CampusMerchantStoreService);
    campusSchools(ctx: RequestContext): Promise<import("./campus-school.entity").CampusSchool[]>;
    campusCreateSchool(ctx: RequestContext, name: string, province?: string, city?: string, districts?: string): Promise<any>;
    campusUpdateSchool(ctx: RequestContext, id: ID, name?: string, enabled?: boolean, sort?: number, province?: string, city?: string, districts?: string): Promise<import("./campus-school.entity").CampusSchool>;
    campusDeleteSchool(ctx: RequestContext, id: ID): Promise<boolean>;
    campusZones(ctx: RequestContext): Promise<import("./campus-zone.entity").CampusZone[]>;
    campusBuildings(ctx: RequestContext, zoneId?: ID): Promise<import("./campus-building.entity").CampusBuilding[]>;
    campusConfig(ctx: RequestContext): Promise<any>;
    campusCreateZone(ctx: RequestContext, name: string, fee: number, schoolId?: ID): Promise<any>;
    campusUpdateZone(ctx: RequestContext, id: ID, name?: string, fee?: number, schoolId?: ID | null): Promise<import("./campus-zone.entity").CampusZone>;
    campusDeleteBuilding(ctx: RequestContext, id: ID): Promise<boolean>;
    campusCreateBuilding(ctx: RequestContext, name: string, zoneId: ID, detail?: string, lat?: number, lng?: number, province?: string, city?: string, district?: string, address?: string): Promise<any>;
    campusUpdateBuilding(ctx: RequestContext, id: ID, input: {
        name?: string;
        detail?: string;
        lat?: number | null;
        lng?: number | null;
        province?: string | null;
        city?: string | null;
        district?: string | null;
        address?: string | null;
    }): Promise<import("./campus-building.entity").CampusBuilding>;
    campusUpdateConfig(ctx: RequestContext, input: any): Promise<any>;
    campusCreateSlot(ctx: RequestContext, input: any): Promise<any>;
    campusUpdateSlot(ctx: RequestContext, id: number, input: any): Promise<import("./delivery-slot.entity").DeliverySlot>;
    campusSlots(ctx: RequestContext): Promise<import("./delivery-slot.entity").DeliverySlot[]>;
    /** R5 跑腿单：幂等创建 0 元载体商品（SKU 查重），C 端 addItemToOrder 用其 variantId */
    campusEnsureErrandProducts(ctx: RequestContext): Promise<{
        variantId: ID;
        sku: string;
    }>;
    /** 拾光达店铺配置：平台超管看全店铺；租户管理员仅看本渠道 */
    campusStoreConfigs(ctx: RequestContext): Promise<import("./waimai-store.service").CampusStoreConfigWithChannel[]>;
    campusUpdateStoreConfig(ctx: RequestContext, channelId: ID, input: any): Promise<import("./waimai-store.service").CampusStoreConfigWithChannel>;
    /** 商户取货店铺坐标（多商户，p48）：按渠道列出全部店铺（含停用） */
    campusMerchantStores(ctx: RequestContext, channelId: ID): Promise<import("./campus-merchant-store.entity").CampusMerchantStore[]>;
    campusCreateMerchantStore(ctx: RequestContext, channelId: ID, input: any): Promise<any>;
    campusUpdateMerchantStore(ctx: RequestContext, channelId: ID, id: ID, input: any): Promise<{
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
    campusDeleteMerchantStore(ctx: RequestContext, channelId: ID, id: ID): Promise<{
        ok: boolean;
    }>;
    /** 运营中心推送/重推外部快递（R2 待推送、R3 外部策略；复用商家侧同源实现，带渠道归属校验） */
    campusAdminDispatchExternal(ctx: RequestContext, orderId: ID, provider: string): Promise<{
        ok: boolean;
        already: boolean;
        thirdPartyNo: any;
        provider?: undefined;
    } | {
        ok: boolean;
        thirdPartyNo: any;
        provider: import("./route-matrix").ExternalProviderCode;
        already?: undefined;
    }>;
    /** 运营中心取消外部快递（换一家重推前，或运力失败回落大厅） */
    campusAdminCancelExternal(ctx: RequestContext, orderId: ID, reason?: string): Promise<{
        ok: boolean;
        skipped: boolean;
        reason?: undefined;
    } | {
        ok: boolean;
        reason: string | undefined;
        skipped?: undefined;
    }>;
    /** R2/R4 档案冲突治本：get-or-create 渠道合并默认配送档案（store-pickup+courier-delivery）并补绑未绑档案变体 */
    campusEnsureDefaultShippingProfile(ctx: RequestContext, channelId: ID): Promise<import("./shipping-profile-ensure.service").CampusEnsureProfileResult>;
    /** JSON 列在 GraphQL 侧按 String 契约下发（前端解析编辑）：避免对象被 String 序列化直接报错 */
    private toConfigView;
    /** 平台超管（跨租户视角）判定：与 cjk wallet-admin 同口径 */
    private isPlatformAdmin;
    /** 租户隔离：平台超管可操作任意渠道，租户管理员只能操作当前渠道（防跨店铺改他人履约配置） */
    private assertChannelScope;
}
