import { Order, OrderService, RequestContext } from '@vendure/core';
import { DataSource } from 'typeorm';
import { CampusBuilding } from './campus-building.entity';
import { CampusFulfillmentConfig } from './campus-fulfillment-config.entity';
import { CampusZone } from './campus-zone.entity';
import { CampusSchool } from './campus-school.entity';
import { DeliverySlot } from './delivery-slot.entity';
export declare class CampusConfigService {
    private dataSource;
    private orderService;
    constructor(dataSource: DataSource, orderService: OrderService);
    listZones(ctx: RequestContext): Promise<CampusZone[]>;
    /** 学校列表（渠道隔离；C 端只读启用中的学校） */
    listSchools(ctx: RequestContext, onlyEnabled?: boolean): Promise<CampusSchool[]>;
    createSchool(ctx: RequestContext, name: string, region?: {
        province?: string | null;
        city?: string | null;
        districts?: string | null;
    }): Promise<any>;
    /** 空串视为清空（null），避免「已配置但为空」与「未配置」两种状态混淆 */
    private normalizeRegionText;
    /** 学校改名/启停/排序/省市区（渠道隔离）；历史地址只存 schoolId，改名不影响已下单快照 */
    updateSchool(ctx: RequestContext, id: number, patch: {
        name?: string;
        enabled?: boolean;
        sort?: number;
        province?: string | null;
        city?: string | null;
        districts?: string | null;
    }): Promise<CampusSchool>;
    /** 删除学校：仅当无校区引用时允许，避免楼栋/地址悬空 */
    deleteSchool(ctx: RequestContext, id: number): Promise<boolean>;
    /** 分区（校区）挂到学校；历史分区可继续不挂学校（视为校外/未归属） */
    private normalizeSchoolId;
    createZone(ctx: RequestContext, name: string, fee: number, schoolId?: number | null): Promise<any>;
    /** 分区改名/改运费/改归属学校（渠道隔离）；分区名被历史订单快照引用，仅改当前配置不影响已下单 */
    updateZone(ctx: RequestContext, id: number, patch: {
        name?: string;
        fee?: number;
        schoolId?: number | null;
    }): Promise<CampusZone>;
    /** 删除楼栋：仅当无订单引用（含历史指向该楼栋的订单）时允许，避免配送目标丢失 */
    deleteBuilding(ctx: RequestContext, id: number): Promise<boolean>;
    /** 楼栋按当前渠道隔离：后台维护页与 C 端选楼都只读本渠道数据 */
    listBuildings(ctx: RequestContext, zoneId?: number): Promise<CampusBuilding[]>;
    /**
     * 按 ID 取楼栋名（跨渠道）。
     * 订单详情可能运行在默认渠道上下文，而楼栋归属下单店铺渠道，按当前渠道查会为空；
     * 订单里只存 buildingId 快照，这里按 ID 直查用于展示兜底。
     */
    buildingNameById(id: string | number): Promise<string | null>;
    createBuilding(ctx: RequestContext, name: string, zoneId: number, detail?: string, lat?: number, lng?: number, standard?: {
        province?: string;
        city?: string;
        district?: string;
        address?: string;
    }): Promise<any>;
    /** 楼栋信息/坐标维护（骑手跟踪页目标点）；仅更新传入字段 */
    updateBuilding(ctx: RequestContext, id: number, patch: {
        name?: string;
        detail?: string;
        lat?: number | null;
        lng?: number | null;
        province?: string | null;
        city?: string | null;
        district?: string | null;
        address?: string | null;
    }): Promise<CampusBuilding>;
    getConfig(ctx: RequestContext): Promise<CampusFulfillmentConfig>;
    /** 允许后台写入的字段白名单：不含 channelId/id/createdAt 等身份列，
     * 防止渠道管理员通过 patch 注入主键或跨渠道绑定（resolver 入参为 any，服务层必须自守）。 */
    private static readonly WRITABLE_FIELDS;
    /** 整型配置的取值范围（分钟/百分比/分） */
    private static readonly INT_RANGES;
    updateConfig(ctx: RequestContext, patch: Partial<CampusFulfillmentConfig>): Promise<CampusFulfillmentConfig>;
    /** 把校园履约配置里的经济字段同步到渠道自定义字段，供平台首页统一读取 */
    private syncEconFieldsToChannel;
    createSlot(ctx: RequestContext, input: {
        slotDate: string;
        startTime: string;
        endTime: string;
        zoneId?: number;
        capacity?: number;
    }): Promise<any>;
    updateSlot(ctx: RequestContext, id: number, patch: {
        capacity?: number;
        active?: boolean;
        startTime?: string;
        endTime?: string;
    }): Promise<DeliverySlot>;
    listSlots(ctx: RequestContext): Promise<DeliverySlot[]>;
    /** C 端可订时段：active 且未过期，带余量 */
    slotsForShop(ctx: RequestContext): Promise<{
        remaining: number;
        slotDate: string;
        startTime: string;
        endTime: string;
        zoneId: import("@vendure/core").ID;
        capacity: number;
        lockedCount: number;
        active: boolean;
        channelId: import("@vendure/core").ID;
        id: import("@vendure/core").ID;
        createdAt: Date;
        updatedAt: Date;
    }[]>;
    /** C 端选楼/选区/选路线/选时段写入 activeOrder。
     * route/slot 可选（向后兼容 plan2 旧调用形态）；route 为 R1/R2/R3；R2 的到校确认走 r2-mark 链路。
     * 校内地址传 zoneId+buildingId（走 R1 两段）；校外地址两者都不传、只传 R3（单段直送），
     * 此时 campusZone/buildingId 落空，运费由 calculator 兜底渠道首个分区出价。 */
    setDeliveryTarget(ctx: RequestContext, zoneId?: number | null, buildingId?: number | null, route?: 'R1' | 'R2' | 'R3', slotId?: number, detail?: string | null, lat?: number | null, lng?: number | null): Promise<Order>;
}
