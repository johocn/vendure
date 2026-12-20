import { Injectable } from '@nestjs/common';
import { Channel, isGraphQlErrorResult, Order, OrderService, RequestContext, UserInputError } from '@vendure/core';
import { DataSource } from 'typeorm';
import { CampusBuilding } from './campus-building.entity';
import { CampusFulfillmentConfig, STORE_NOTICE_MAX_LENGTH } from './campus-fulfillment-config.entity';
import { CampusZone } from './campus-zone.entity';
import { CampusSchool } from './campus-school.entity';
import { DeliverySlot } from './delivery-slot.entity';
import { normalizeDeliveryFeeTiers } from './delivery-fee-tiers';
import { normalizeClosureDates } from './closure-calendar';
import { listHandoverPoints } from './route-matrix';
import { normalizeHandoverSlots } from './handover-slot';
import { normalizeRiderIncentive } from './rider-incentive';
import { CampusMerchantStore } from './campus-merchant-store.entity';

/** 本地日期 YYYY-MM-DD（slotDate 为本地日期字符串，勿用 UTC 的 toISOString） */
function localDateStr(d: Date): string {
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${d.getFullYear()}-${m}-${day}`;
}

/** 本地 HH:mm，用于判断当天时段是否已结束 */
function localHhmm(d: Date): string {
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

const SLOT_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const SLOT_TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/** 时段入参校验（create/update 共用）：日期/时刻格式 + 起止先后 */
function normalizeSlotDate(v: unknown): string {
    const s = String(v ?? '').trim();
    if (!SLOT_DATE_RE.test(s)) throw new UserInputError('日期格式必须为 YYYY-MM-DD');
    return s;
}

function normalizeSlotTime(v: unknown, label: string): string {
    const s = String(v ?? '').trim();
    if (!SLOT_TIME_RE.test(s)) throw new UserInputError(`${label}格式必须为 HH:mm`);
    return s;
}

function normalizeCapacity(v: unknown): number {
    const n = Number(v);
    if (!Number.isInteger(n) || n < 1 || n > 9999) throw new UserInputError('时段容量必须为 1-9999 的整数');
    return n;
}

/** 经纬度范围校验（未传返回 null） */
function normalizeCoord(v: unknown, kind: 'lat' | 'lng'): number | null {
    if (v == null || v === '') return null;
    const n = Number(v);
    if (!Number.isFinite(n) || (kind === 'lat' ? Math.abs(n) > 90 : Math.abs(n) > 180)) {
        throw new UserInputError(kind === 'lat' ? '纬度必须在 -90~90 之间' : '经度必须在 -180~180 之间');
    }
    return n;
}

@Injectable()
export class CampusConfigService {
    constructor(private dataSource: DataSource, private orderService: OrderService) {}

    listZones(ctx: RequestContext) {
        return this.dataSource.getRepository(CampusZone).find({ where: { channelId: ctx.channelId as any } });
    }

    /** 学校列表（渠道隔离；C 端只读启用中的学校） */
    listSchools(ctx: RequestContext, onlyEnabled = false) {
        const where: any = { channelId: ctx.channelId as any };
        if (onlyEnabled) where.enabled = true;
        return this.dataSource.getRepository(CampusSchool).find({ where, order: { sort: 'ASC' as any, id: 'ASC' as any } });
    }

    async createSchool(
        ctx: RequestContext,
        name: string,
        region?: { province?: string | null; city?: string | null; districts?: string | null },
    ) {
        const schoolName = String(name ?? '').trim();
        if (!schoolName) throw new UserInputError('学校名称不能为空');
        const exists = await this.dataSource
            .getRepository(CampusSchool)
            .findOne({ where: { name: schoolName, channelId: ctx.channelId as any } });
        if (exists) throw new UserInputError('该学校已存在');
        return this.dataSource.getRepository(CampusSchool).save({
            name: schoolName,
            channelId: ctx.channelId,
            enabled: true,
            sort: 0,
            province: this.normalizeRegionText(region?.province),
            city: this.normalizeRegionText(region?.city),
            districts: this.normalizeRegionText(region?.districts),
        } as any);
    }

    /** 空串视为清空（null），避免「已配置但为空」与「未配置」两种状态混淆 */
    private normalizeRegionText(v?: string | null): string | null {
        const s = String(v ?? '').trim();
        if (!s) return null;
        // 区县允许多个：去重、去空，统一英文逗号
        if (s.includes(',') || s.includes('，')) {
            const parts = s.split(/[,，]/).map(x => x.trim()).filter(Boolean);
            return parts.length ? Array.from(new Set(parts)).join(',') : null;
        }
        return s;
    }

    /** 学校改名/启停/排序/省市区（渠道隔离）；历史地址只存 schoolId，改名不影响已下单快照 */
    async updateSchool(
        ctx: RequestContext,
        id: number,
        patch: {
            name?: string;
            enabled?: boolean;
            sort?: number;
            province?: string | null;
            city?: string | null;
            districts?: string | null;
        },
    ) {
        const repo = this.dataSource.getRepository(CampusSchool);
        const school = await repo.findOne({ where: { id: id as any, channelId: ctx.channelId as any } });
        if (!school) throw new UserInputError('学校不存在');
        if (patch.name !== undefined) {
            const name = String(patch.name ?? '').trim();
            if (!name) throw new UserInputError('学校名称不能为空');
            school.name = name;
        }
        if (patch.enabled !== undefined) school.enabled = !!patch.enabled;
        if (patch.sort !== undefined) school.sort = Number(patch.sort) || 0;
        if (patch.province !== undefined) school.province = this.normalizeRegionText(patch.province);
        if (patch.city !== undefined) school.city = this.normalizeRegionText(patch.city);
        if (patch.districts !== undefined) school.districts = this.normalizeRegionText(patch.districts);
        return repo.save(school);
    }

    /** 删除学校：仅当无校区引用时允许，避免楼栋/地址悬空 */
    async deleteSchool(ctx: RequestContext, id: number) {
        const repo = this.dataSource.getRepository(CampusSchool);
        const school = await repo.findOne({ where: { id: id as any, channelId: ctx.channelId as any } });
        if (!school) throw new UserInputError('学校不存在');
        const zones = await this.dataSource
            .getRepository(CampusZone)
            .count({ where: { schoolId: id as any, channelId: ctx.channelId as any } });
        if (zones > 0) throw new UserInputError(`该学校下还有 ${zones} 个校区，请先删除校区`);
        await repo.remove(school);
        return true;
    }

    /** 分区（校区）挂到学校；历史分区可继续不挂学校（视为校外/未归属） */
    private async normalizeSchoolId(ctx: RequestContext, schoolId?: number | null): Promise<number | null> {
        if (schoolId == null || schoolId === ('' as any)) return null;
        const school = await this.dataSource
            .getRepository(CampusSchool)
            .findOne({ where: { id: Number(schoolId) as any, channelId: ctx.channelId as any } });
        if (!school) throw new UserInputError('学校不存在或不属于当前店铺');
        return Number(school.id);
    }

    async createZone(ctx: RequestContext, name: string, fee: number, schoolId?: number | null) {
        const zoneName = String(name ?? '').trim();
        if (!zoneName) throw new UserInputError('分区名称不能为空');
        const zoneFee = Number(fee);
        if (!Number.isInteger(zoneFee) || zoneFee < 0) throw new UserInputError('分区运费必须为非负整数（分）');
        return this.dataSource.getRepository(CampusZone).save({
            name: zoneName,
            fee: zoneFee,
            channelId: ctx.channelId,
            schoolId: await this.normalizeSchoolId(ctx, schoolId),
        } as any);
    }

    /** 分区改名/改运费/改归属学校（渠道隔离）；分区名被历史订单快照引用，仅改当前配置不影响已下单 */
    async updateZone(
        ctx: RequestContext,
        id: number,
        patch: { name?: string; fee?: number; schoolId?: number | null },
    ) {
        const repo = this.dataSource.getRepository(CampusZone);
        const zone = await repo.findOne({ where: { id: id as any, channelId: ctx.channelId as any } });
        if (!zone) throw new UserInputError('分区不存在');
        if (patch.name !== undefined) {
            const name = String(patch.name).trim();
            if (!name) throw new UserInputError('分区名称不能为空');
            zone.name = name;
        }
        if (patch.fee !== undefined) {
            const fee = Number(patch.fee);
            if (!Number.isInteger(fee) || fee < 0) throw new UserInputError('分区运费必须为非负整数（分）');
            zone.fee = fee;
        }
        if (patch.schoolId !== undefined) {
            zone.schoolId = (await this.normalizeSchoolId(ctx, patch.schoolId)) as any;
        }
        return repo.save(zone);
    }

    /** 删除楼栋：仅当无订单引用（含历史指向该楼栋的订单）时允许，避免配送目标丢失 */
    async deleteBuilding(ctx: RequestContext, id: number) {
        const repo = this.dataSource.getRepository(CampusBuilding);
        const building = await repo.findOne({ where: { id: id as any, channelId: ctx.channelId as any } });
        if (!building) throw new UserInputError('宿舍楼不存在');
        const used = await this.dataSource
            .getRepository(Order)
            .createQueryBuilder('order')
            .where('order.customFields.buildingId = :bid', { bid: String(id) })
            .getCount();
        if (used > 0) throw new UserInputError(`该宿舍楼已有 ${used} 个订单引用，不能删除`);
        await repo.remove(building);
        return true;
    }

    /** 楼栋按当前渠道隔离：后台维护页与 C 端选楼都只读本渠道数据 */
    listBuildings(ctx: RequestContext, zoneId?: number) {
        const where: any = { channelId: ctx.channelId as any };
        if (zoneId) where.zoneId = zoneId;
        return this.dataSource.getRepository(CampusBuilding).find({ where });
    }

    /**
     * 按 ID 取楼栋名（跨渠道）。
     * 订单详情可能运行在默认渠道上下文，而楼栋归属下单店铺渠道，按当前渠道查会为空；
     * 订单里只存 buildingId 快照，这里按 ID 直查用于展示兜底。
     */
    async buildingNameById(id: string | number): Promise<string | null> {
        const row = await this.dataSource.getRepository(CampusBuilding).findOne({ where: { id: Number(id) as any } });
        return row?.name ?? null;
    }

    async createBuilding(
        ctx: RequestContext,
        name: string,
        zoneId: number,
        detail?: string,
        lat?: number,
        lng?: number,
        standard?: { province?: string; city?: string; district?: string; address?: string },
    ) {
        const buildingName = String(name ?? '').trim();
        if (!buildingName) throw new UserInputError('楼栋名称不能为空');
        // 分区必须属于当前店铺，防止把楼栋挂到别家分区
        const zone = await this.dataSource
            .getRepository(CampusZone)
            .findOne({ where: { id: zoneId as any, channelId: ctx.channelId as any } });
        if (!zone) throw new UserInputError('分区不存在或不属于当前店铺');
        return this.dataSource.getRepository(CampusBuilding).save({
            name: buildingName,
            zoneId: Number(zoneId),
            detail: detail?.trim() || null,
            lat: normalizeCoord(lat, 'lat'),
            lng: normalizeCoord(lng, 'lng'),
            province: standard?.province?.trim() || null,
            city: standard?.city?.trim() || null,
            district: standard?.district?.trim() || null,
            address: standard?.address?.trim() || null,
            channelId: ctx.channelId,
        } as any);
    }

    /** 楼栋信息/坐标维护（骑手跟踪页目标点）；仅更新传入字段 */
    async updateBuilding(
        ctx: RequestContext,
        id: number,
        patch: {
            name?: string;
            detail?: string;
            lat?: number | null;
            lng?: number | null;
            province?: string | null;
            city?: string | null;
            district?: string | null;
            address?: string | null;
        },
    ) {
        const repo = this.dataSource.getRepository(CampusBuilding);
        // 渠道过滤：不允许跨店铺改别家楼栋
        const building = await repo.findOne({ where: { id: id as any, channelId: ctx.channelId as any } });
        if (!building) throw new UserInputError('宿舍楼不存在');
        if (patch.name !== undefined) {
            const name = String(patch.name ?? '').trim();
            if (!name) throw new UserInputError('楼栋名称不能为空');
            building.name = name;
        }
        if (patch.detail !== undefined) building.detail = patch.detail;
        if (patch.lat !== undefined) building.lat = normalizeCoord(patch.lat, 'lat') as any;
        if (patch.lng !== undefined) building.lng = normalizeCoord(patch.lng, 'lng') as any;
        if (patch.province !== undefined) building.province = (patch.province ?? '').trim() || (null as any);
        if (patch.city !== undefined) building.city = (patch.city ?? '').trim() || (null as any);
        if (patch.district !== undefined) building.district = (patch.district ?? '').trim() || (null as any);
        if (patch.address !== undefined) building.address = (patch.address ?? '').trim() || (null as any);
        return repo.save(building);
    }

    async getConfig(ctx: RequestContext): Promise<CampusFulfillmentConfig> {
        const repo = this.dataSource.getRepository(CampusFulfillmentConfig);
        let cfg = await repo.findOne({ where: { channelId: ctx.channelId as any } });
        if (!cfg) {
            // 显式写入默认值（与实体列默认值一致），保证内存对象与 DB 默认一致
            cfg = await repo.save(
                new CampusFulfillmentConfig({
                    channelId: ctx.channelId,
                    routesEnabled: ['R1', 'R3', 'R4', 'R5'],
                    riderCommissionRate: 100,
                    autoAssignMinutes: 10,
                    paused: false,
                } as any),
            );
        }
        return cfg;
    }

    /** 允许后台写入的字段白名单：不含 channelId/id/createdAt 等身份列，
     * 防止渠道管理员通过 patch 注入主键或跨渠道绑定（resolver 入参为 any，服务层必须自守）。 */
    private static readonly WRITABLE_FIELDS = new Set<string>([
        'routesEnabled', 'riderCommissionRate', 'autoAssignMinutes', 'paused', 'autoRefundMinutes',
        'inProgressSlaMinutes', 'compensationCouponTemplateId', 'deliveryMinutes', 'minOrderAmount',
        'deliveryFee', 'storeAddress', 'storePhone', 'storeNotice', 'errandBaseFee', 'thirdPartyBaseFee',
        'freeShippingThreshold', 'deliveryFeeTiers', 'merchantConfirmEnabled', 'merchantAutoOpenMinutes',
        'autoAcceptEnabled', 'autoAcceptDelaySeconds', 'autoAcceptDailyLimit', 'autoAcceptRoutes',
        'closureDates',
        'timeoutCompensationEnabled', 'timeoutGraceMinutes', 'timeoutCompensationWindowHours',
        'timeoutCompensationCouponTemplateId',
        'notifyTemplateAccepted', 'notifyTemplateRiderAssigned', 'notifyTemplateCookingDone',
        'notifyTemplateDelivered', 'notifyTemplateExceptionHandled', 'notifyTemplateArrivedHandover',
        'notifyTemplateDeliveryFallback', 'notifyTemplateOrderPlaced',
        'notifyTemplatePaymentPending', 'notifyTemplateCancelled', 'notifyTemplateAfterSales',
        'notifyTemplateAddressChanged', 'h5BaseUrl', 'printMode', 'routeFirstLeg', 'handoverPoints',
        'providerShopNo', 'merchantAcceptMinutes', 'externalPushTimeoutMinutes', 'externalFallbackMinutes',
        'prepMinutes',
        'storeLat', 'storeLng', 'dynamicPricing', 'shiftCheckEnabled', 'blacklistAutoCancelCount',
        // P3-1 骑手动态激励（高峰/预约兑现/冲单奖）
        'riderIncentive',
        // P2-4 无人配送通道（接口占位）
        'unmannedDeliveryEnabled', 'unmannedDeliveryProvider', 'unmannedDeliveryEndpoint', 'unmannedDeliveryKey',
    ]);

    /** 整型配置的取值范围（分钟/百分比/分） */
    private static readonly INT_RANGES: Record<string, [number, number]> = {
        riderCommissionRate: [0, 100],
        autoAssignMinutes: [1, 120],
        autoRefundMinutes: [1, 240],
        inProgressSlaMinutes: [1, 240],
        merchantAutoOpenMinutes: [1, 240],
        autoAcceptDelaySeconds: [0, 600],
        autoAcceptDailyLimit: [0, 999],
        merchantAcceptMinutes: [0, 240],
        externalPushTimeoutMinutes: [1, 240],
        externalFallbackMinutes: [1, 240],
        deliveryMinutes: [1, 240],
        prepMinutes: [1, 120],
        minOrderAmount: [0, 100_000_00],
        deliveryFee: [0, 100_000_00],
        errandBaseFee: [0, 100_000_00],
        thirdPartyBaseFee: [0, 100_000_00],
        freeShippingThreshold: [0, 100_000_00],
        blacklistAutoCancelCount: [0, 50],
    };

    async updateConfig(ctx: RequestContext, patch: Partial<CampusFulfillmentConfig>) {
        const cfg = await this.getConfig(ctx);
        const unknown = Object.keys(patch ?? {}).filter(k => !CampusConfigService.WRITABLE_FIELDS.has(k));
        if (unknown.length) {
            throw new UserInputError(`不支持的配置字段：${unknown.join(', ')}`);
        }
        // 数值字段统一强制取整 + 区间校验：防负数/小数/超大值把调度节奏改坏
        for (const [field, [min, max]] of Object.entries(CampusConfigService.INT_RANGES)) {
            if ((patch as any)[field] === undefined || (patch as any)[field] === null) continue;
            const v = Number((patch as any)[field]);
            if (!Number.isInteger(v) || v < min || v > max) {
                throw new UserInputError(`${field} 必须为 ${min}-${max} 的整数`);
            }
            (patch as any)[field] = v;
        }
        // 模板消息/域名等字符串字段做长度上限，防超长文本撑爆数据库列
        const stringLimits: Record<string, number> = {
            storeAddress: 200, storePhone: 32, storeNotice: STORE_NOTICE_MAX_LENGTH, h5BaseUrl: 200,
            compensationCouponTemplateId: 128, timeoutCompensationCouponTemplateId: 128,
            notifyTemplateAccepted: 128, notifyTemplateRiderAssigned: 128, notifyTemplateCookingDone: 128,
            notifyTemplateDelivered: 128, notifyTemplateExceptionHandled: 128,
            notifyTemplateArrivedHandover: 128, notifyTemplateDeliveryFallback: 128,
            notifyTemplateOrderPlaced: 128,
            notifyTemplatePaymentPending: 128, notifyTemplateCancelled: 128, notifyTemplateAfterSales: 128,
            notifyTemplateAddressChanged: 128,
            unmannedDeliveryEndpoint: 255, unmannedDeliveryKey: 128,
        };
        for (const [field, limit] of Object.entries(stringLimits)) {
            const v = (patch as any)[field];
            if (typeof v === 'string' && v.length > limit) {
                throw new UserInputError(`${field} 长度不能超过 ${limit} 字符`);
            }
        }
        if (patch.routesEnabled !== undefined) {
            const routes = patch.routesEnabled;
            if (!Array.isArray(routes) || routes.some(r => !['R1', 'R2', 'R3', 'R4', 'R5'].includes(String(r)))) {
                throw new UserInputError('配送路线配置不合法');
            }
            patch.routesEnabled = Array.from(new Set(routes.map(r => String(r))));
        }
        // 休业日历（§70）：写入前严格校验（真实日期 / 不早于今天 / 最多提前 90 天 / 最多 30 条）
        if (patch.closureDates !== undefined) {
            try {
                patch.closureDates = normalizeClosureDates(patch.closureDates);
            } catch (e: any) {
                throw new UserInputError(e?.message || '休业日历不合法');
            }
        }
        // 自动接单适用范围（§69）：只接受 R1/R2/R3，空数组回落全部（不允许一条路线都不选）
        if (patch.autoAcceptRoutes !== undefined && patch.autoAcceptRoutes !== null) {
            const list = Array.isArray(patch.autoAcceptRoutes)
                ? patch.autoAcceptRoutes
                : String(patch.autoAcceptRoutes).split(',');
            const picked = list.map(r => String(r ?? '').trim().toUpperCase()).filter(Boolean);
            if (picked.some(r => !['R1', 'R2', 'R3'].includes(r))) {
                throw new UserInputError('自动接单适用范围不合法（仅支持 R1/R2/R3）');
            }
            patch.autoAcceptRoutes = picked.length ? Array.from(new Set(picked)) : ['R1', 'R2', 'R3'];
        }
        if (patch.printMode !== undefined && patch.printMode !== null
            && !['off', 'onPaid', 'onAccepted'].includes(String(patch.printMode))) {
            throw new UserInputError('打印时机不合法');
        }
        // 超时赔付（P2）：开启必须指定券模板；宽限非法值直接拒绝，不再静默回落默认 10 分钟
        if (patch.timeoutGraceMinutes != null) {
            const grace = Number(patch.timeoutGraceMinutes);
            if (!Number.isInteger(grace) || grace < 0 || grace > 240) {
                throw new UserInputError('超时宽限必须为 0-240 的整数（分钟）');
            }
            patch.timeoutGraceMinutes = grace;
        }
        // 赔付回扫窗口（P2）：1-168h，避免窗口过大把陈年旧单批量补赔
        if (patch.timeoutCompensationWindowHours != null) {
            const hours = Number(patch.timeoutCompensationWindowHours);
            if (!Number.isInteger(hours) || hours < 1 || hours > 168) {
                throw new UserInputError('赔付回扫窗口必须为 1-168 的整数（小时）');
            }
            patch.timeoutCompensationWindowHours = hours;
        }
        // 超时赔付（P2）：仅在本次修改触碰赔付字段时校验「开启必须有券模板」，
        // 否则存量「开启但缺模板」的渠道任何无关配置（营业开关/公告/自动接单）都会被连带拒绝
        const touchesCompensation =
            patch.timeoutCompensationEnabled !== undefined
            || patch.timeoutCompensationCouponTemplateId !== undefined;
        if (touchesCompensation) {
            const nextEnabled =
                patch.timeoutCompensationEnabled !== undefined ? !!patch.timeoutCompensationEnabled : cfg.timeoutCompensationEnabled;
            const nextTemplate =
                patch.timeoutCompensationCouponTemplateId !== undefined
                    ? patch.timeoutCompensationCouponTemplateId
                    : cfg.timeoutCompensationCouponTemplateId;
            if (nextEnabled && !nextTemplate) {
                throw new UserInputError('开启超时赔付前必须选择赔付券模板');
            }
        }
        // 坐标（P2）：非法经纬度会让导航/取货点失效且前端无感，直接拒绝
        for (const [field, limit] of [['storeLat', 90], ['storeLng', 180]] as Array<[string, number]>) {
            const v = (patch as any)[field];
            if (v === undefined || v === null) continue;
            const num = Number(v);
            if (!Number.isFinite(num) || Math.abs(num) > limit) {
                throw new UserInputError(`${field} 必须是合法的${field === 'storeLat' ? '纬' : '经'}度`);
            }
            (patch as any)[field] = num;
        }
        // 结构化配置（P2）：必须是对象，防字符串/数组写法把 JSON 列写坏导致交接点/计价静默失效
        for (const field of ['routeFirstLeg', 'providerShopNo', 'dynamicPricing']) {
            const v = (patch as any)[field];
            if (v !== undefined && v !== null && (typeof v !== 'object' || Array.isArray(v))) {
                throw new UserInputError(`${field} 必须是对象`);
            }
        }
        // 骑手动态激励（P3-1）：严格校验并归一，脏结构直接拒绝（避免 JSON 列写坏后静默不发奖）
        if (patch.riderIncentive !== undefined) {
            try {
                patch.riderIncentive = normalizeRiderIncentive(patch.riderIncentive) as any;
            } catch (e: any) {
                throw new UserInputError(e?.message || '骑手激励配置不合法');
            }
        }
        // 配送费阶梯（P3-4）：接受数组或 JSON 字符串，统一严格校验后存数组
        if (patch.deliveryFeeTiers !== undefined) {
            try {
                const raw = typeof patch.deliveryFeeTiers === 'string'
                    ? (String(patch.deliveryFeeTiers).trim() ? JSON.parse(patch.deliveryFeeTiers as any) : null)
                    : patch.deliveryFeeTiers;
                patch.deliveryFeeTiers = normalizeDeliveryFeeTiers(raw) as any;
            } catch (e: any) {
                throw new UserInputError(e?.message || '配送费阶梯不合法');
            }
        }
        if (patch.handoverPoints !== undefined && patch.handoverPoints !== null) {
            const points = patch.handoverPoints as Record<string, any>;
            if (typeof points !== 'object' || Array.isArray(points)) {
                throw new UserInputError('handoverPoints 必须是对象');
            }
            for (const [route, list] of Object.entries(points)) {
                if (!Array.isArray(list)) throw new UserInputError(`交接点 ${route} 必须是数组`);
                for (const p of list) {
                    if (!p || typeof p !== 'object'
                        || !Number.isFinite(Number(p.lat)) || !Number.isFinite(Number(p.lng))) {
                        throw new UserInputError(`交接点 ${route} 坐标不合法`);
                    }
                    // 格口（P1）：非数组/前缀重复/数量越界直接拒绝，并回写归一值（前缀大写去空格）
                    if ((p as any).slots !== undefined && (p as any).slots !== null) {
                        try {
                            (p as any).slots = normalizeHandoverSlots((p as any).slots);
                        } catch (e: any) {
                            throw new UserInputError(
                                `交接点 ${route}/${String(p.name ?? '').trim() || '未命名'} 格口配置不合法：${e?.message ?? e}`,
                            );
                        }
                    }
                }
            }
        }
        // 路线完备性（P1/#2）：R1/R2 恒走「校园交接点 + 传信者接力」，缺交接点会在支付后静默降级为
        // 传信者到店直送（campusCause=no_handover_point），但运费仍按 R1/R2 收。
        // 放在交接点结构校验之后，保证非法结构优先报结构错误；
        // 仅在本次修改触碰路线或前置配置时校验，避免存量渠道改公告等无关字段被连带拒绝。
        const touchesRoutePrereq =
            patch.routesEnabled !== undefined
            || patch.storeLat !== undefined || patch.storeLng !== undefined
            || patch.handoverPoints !== undefined;
        const nextRoutes = (patch.routesEnabled !== undefined ? patch.routesEnabled : cfg.routesEnabled ?? []) as string[];
        if (touchesRoutePrereq && nextRoutes.includes('R1')) {
            const points = patch.handoverPoints !== undefined ? patch.handoverPoints : (cfg.handoverPoints as any);
            if (!listHandoverPoints('R1', { handoverPoints: points } as any).length) {
                throw new UserInputError('启用 R1 前必须配置 R1 校园交接点（名称与经纬度）');
            }
        }
        if (touchesRoutePrereq && nextRoutes.includes('R2')) {
            const lat = patch.storeLat !== undefined ? patch.storeLat : cfg.storeLat;
            const lng = patch.storeLng !== undefined ? patch.storeLng : cfg.storeLng;
            if (lat == null || lng == null) {
                throw new UserInputError('启用 R2 前必须填写门店取货点经纬度');
            }
            const points = patch.handoverPoints !== undefined ? patch.handoverPoints : (cfg.handoverPoints as any);
            if (!listHandoverPoints('R2', { handoverPoints: points } as any).length) {
                throw new UserInputError('启用 R2 前必须配置 R2 校园交接点（名称与经纬度）');
            }
        }
        Object.assign(cfg, patch);
        const saved = await this.dataSource.getRepository(CampusFulfillmentConfig).save(cfg);
        await this.syncEconFieldsToChannel(saved);
        return saved;
    }

    /** 把校园履约配置里的经济字段同步到渠道自定义字段，供平台首页统一读取 */
    private async syncEconFieldsToChannel(cfg: CampusFulfillmentConfig) {
        try {
            const repo = this.dataSource.getRepository(Channel);
            const channel = await repo.findOne({ where: { id: cfg.channelId as any } });
            if (!channel) return;
            const cf = { ...((channel.customFields ?? {}) as any) };
            cf.deliveryFee = cfg.deliveryFee ?? null;
            cf.freeShippingThreshold = cfg.freeShippingThreshold ?? null;
            cf.deliveryMinutes = cfg.deliveryMinutes ?? null;
            cf.minOrderAmount = cfg.minOrderAmount ?? null;
            await repo.update(cfg.channelId as any, { customFields: cf } as any);
        } catch (e: any) {
            // 同步失败不回滚主配置；由回填任务或下次保存修复
            // eslint-disable-next-line no-console
            console.error('[CampusConfig] sync econ fields failed:', e?.message);
        }
    }

    async createSlot(
        ctx: RequestContext,
        input: { slotDate: string; startTime: string; endTime: string; zoneId?: number; capacity?: number },
    ) {
        const slotDate = normalizeSlotDate(input.slotDate);
        const startTime = normalizeSlotTime(input.startTime, '开始时间');
        const endTime = normalizeSlotTime(input.endTime, '结束时间');
        if (startTime >= endTime) throw new UserInputError('开始时间必须早于结束时间');
        const capacity = input.capacity == null ? 20 : normalizeCapacity(input.capacity);
        let zoneId: number | null = null;
        if (input.zoneId != null) {
            zoneId = Number(input.zoneId);
            const zone = await this.dataSource
                .getRepository(CampusZone)
                .findOne({ where: { id: zoneId as any, channelId: ctx.channelId as any } });
            if (!zone) throw new UserInputError('分区不存在或不属于当前店铺');
        }
        const repo = this.dataSource.getRepository(DeliverySlot);
        // 同店铺同日期同开始时间（同分区）已有生效时段 → 拒绝重复创建
        const dup = await repo.findOne({
            where: {
                channelId: ctx.channelId as any,
                slotDate,
                startTime,
                zoneId: zoneId as any,
                active: true,
            },
        });
        if (dup) throw new UserInputError('同一时段已存在，请勿重复创建');
        return repo.save({
            slotDate,
            startTime,
            endTime,
            zoneId,
            capacity,
            active: true,
            channelId: ctx.channelId,
        } as any);
    }

    async updateSlot(
        ctx: RequestContext,
        id: number,
        patch: { capacity?: number; active?: boolean; startTime?: string; endTime?: string },
    ) {
        const repo = this.dataSource.getRepository(DeliverySlot);
        // 渠道隔离：只能改本渠道时段（DeliverySlot.channelId 物理列，直接按标量查）
        const slot = await repo.findOne({ where: { id: id as any, channelId: ctx.channelId as any } });
        if (!slot) throw new UserInputError('时段不存在');
        if (patch.capacity !== undefined) patch.capacity = normalizeCapacity(patch.capacity);
        const startTime = patch.startTime !== undefined
            ? normalizeSlotTime(patch.startTime, '开始时间')
            : slot.startTime;
        const endTime = patch.endTime !== undefined ? normalizeSlotTime(patch.endTime, '结束时间') : slot.endTime;
        if (startTime >= endTime) throw new UserInputError('开始时间必须早于结束时间');
        Object.assign(slot, patch, { startTime, endTime });
        return repo.save(slot);
    }

    async listSlots(ctx: RequestContext) {
        return this.dataSource.getRepository(DeliverySlot).find({
            where: { channelId: ctx.channelId as any },
            order: { slotDate: 'ASC', startTime: 'ASC' },
        });
    }

    /** C 端可订时段：active 且未过期，带余量 */
    async slotsForShop(ctx: RequestContext) {
        const slots = await this.dataSource.getRepository(DeliverySlot).find({
            where: { channelId: ctx.channelId as any, active: true },
            order: { slotDate: 'ASC', startTime: 'ASC' },
        });
        // 本地时区口径（slotDate 是本地日期字符串，不能用 toISOString 的 UTC 日期比较，
        // 否则 00:00–08:00 会少显示/多显示一天）
        const now = new Date();
        const today = localDateStr(now);
        const hhmm = localHhmm(now);
        return slots
            .filter(s => s.active)
            .filter(s => s.slotDate > today || (s.slotDate === today && s.endTime > hhmm))
            .map(s => ({ ...s, remaining: Math.max(0, s.capacity - s.lockedCount) }))
            .filter(s => s.remaining > 0);
    }

    /** C 端选楼/选区/选路线/选时段写入 activeOrder。
     * route/slot 可选（向后兼容 plan2 旧调用形态）；route 为 R1/R2/R3；R2 的到校确认走 r2-mark 链路。
     * 校内地址传 zoneId+buildingId（走 R1 两段）；校外地址两者都不传、只传 R3（单段直送），
     * 此时 campusZone/buildingId 落空，运费由 calculator 兜底渠道首个分区出价。 */
    async setDeliveryTarget(
        ctx: RequestContext,
        zoneId?: number | null,
        buildingId?: number | null,
        route?: 'R1' | 'R2' | 'R3',
        slotId?: number,
        detail?: string | null,
        lat?: number | null,
        lng?: number | null,
    ) {
        const zone = zoneId != null
            ? await this.dataSource.getRepository(CampusZone).findOne({ where: { id: zoneId as any } })
            : null;
        if (zoneId != null && !zone) throw new UserInputError('分区不存在');
        // 跨店守卫：只能选本渠道分区/楼栋
        if (zone && Number(zone.channelId) !== Number(ctx.channelId)) throw new UserInputError('分区不属于当前店铺');
        const building = buildingId != null
            ? await this.dataSource.getRepository(CampusBuilding).findOne({ where: { id: buildingId as any } })
            : null;
        if (buildingId != null && !building) throw new UserInputError('宿舍楼不存在');
        if (building) {
            if (!zone || Number(building.zoneId) !== Number(zone.id) || Number(building.channelId) !== Number(ctx.channelId)) {
                throw new UserInputError('楼栋不属于所选分区');
            }
        }
        // 校内两段接力必须落到具体校区/楼栋；校外单段（R3）允许不带校区/楼栋
        if ((route === 'R1' || route === 'R2') && (!zone || !building)) {
            throw new UserInputError('请先选择校区与楼栋');
        }
        // R2 与 R1/R3 同走 zone/building 写入（R2 原单收宿舍楼信息供接力预填）；R4 不经骑手不落此链路
        if (route && !['R1', 'R2', 'R3'].includes(route)) throw new UserInputError('配送路线不合法');
        if (route) {
            // 路线开关校验：渠道关闭某路线后 C 端不能再下该路线的单（读不到配置按未启用处理）
            const cfgRepo = this.dataSource.getRepository(CampusFulfillmentConfig);
            const cfg = await cfgRepo.findOne({ where: { channelId: ctx.channelId as any } });
            const enabled: string[] | undefined = cfg?.routesEnabled;
            if (!cfg || !enabled || !enabled.includes(route)) {
                throw new UserInputError('该配送路线当前不可用');
            }
            // R1/R2 派单前置（P1）：缺对应路线交接点时提前拦截，避免支付后才降级为传信者到店直送
            // （运费仍按 R1/R2 收、时效承诺失真）。R1 只需交接点；R2 还必须有门店取货坐标。
            if (route === 'R1' && !listHandoverPoints('R1', cfg as any).length) {
                throw new UserInputError('该配送路线当前不可用');
            }
            if (route === 'R2') {
                // 多商户（p48）：任一启用店铺有坐标，或渠道兜底坐标存在，即可走 R2
                let hasPickup = cfg.storeLat != null && cfg.storeLng != null;
                if (!hasPickup) {
                    try {
                        const storeRepo = this.dataSource.getRepository(CampusMerchantStore);
                        const enabledStores = storeRepo
                            ? await storeRepo.count({ where: { channelId: ctx.channelId as any, enabled: true as any } })
                            : 0;
                        hasPickup = enabledStores > 0;
                    } catch {
                        // 店铺表未就绪时不阻断路线选择，退回渠道兜底坐标判断
                        hasPickup = false;
                    }
                }
                if (!hasPickup) {
                    throw new UserInputError('该配送路线当前不可用');
                }
                if (!listHandoverPoints('R2', cfg as any).length) {
                    throw new UserInputError('该配送路线当前不可用');
                }
            }
        }
        const fields: Record<string, any> = {
            buildingId: building ? String(building.id) : null,
            campusZone: zone ? zone.name : null,
        };
        // 校外单段：把标准地址文本落到 deliveryDetail，骑手端导航/详情即便没有楼栋也能看到送达点
        if (detail !== undefined) {
            const text = String(detail ?? '').trim();
            fields.deliveryDetail = text || null;
        }
        // 顾客标注的送达坐标（gcj02，校外/无楼栋单）：有坐标骑手才能导航到楼下；
        // 未标注也允许下单（结算页已提示无法送到楼下），传 null 表示撤销标注。
        if (lat !== undefined || lng !== undefined) {
            const la = lat == null ? NaN : Number(lat);
            const ln = lng == null ? NaN : Number(lng);
            const empty = (lat == null || lat === ('' as any)) && (lng == null || lng === ('' as any));
            if (empty) {
                fields.lat = null;
                fields.lng = null;
            } else {
                if (!Number.isFinite(la) || !Number.isFinite(ln)) throw new UserInputError('送达坐标不合法');
                if (la < -90 || la > 90 || ln < -180 || ln > 180) throw new UserInputError('送达坐标超出范围');
                fields.lat = la;
                fields.lng = ln;
            }
        }
        if (route) fields.fulfillmentRoute = route;
        if (slotId != null) {
            const slot = await this.dataSource.getRepository(DeliverySlot).findOne({ where: { id: slotId as any } });
            if (!slot || !slot.active || Number(slot.channelId) !== Number(ctx.channelId)) {
                throw new UserInputError('时段不可用');
            }
            // 分区专属时段只能选对应分区（null=全分区通用）
            if (slot.zoneId != null && (!zone || Number(slot.zoneId) !== Number(zone.id))) {
                throw new UserInputError('该时段不属于所选分区');
            }
            const now = new Date();
            const today = localDateStr(now);
            const hhmm = localHhmm(now);
            if (slot.slotDate < today || (slot.slotDate === today && slot.endTime <= hhmm)) {
                throw new UserInputError('时段已过期，请重新选择');
            }
            if (slot.lockedCount >= slot.capacity) throw new UserInputError('该时段已满');
            fields.deliverySlotId = String(slotId);
            fields.deliverySlotText = `${slot.slotDate} ${slot.startTime}-${slot.endTime}`;
            // 预约锚点 = 时段开始时间（本地时区解析，plan 3.1）；调度 job 于该时点前 30min 放量
            fields.scheduledFor = new Date(`${slot.slotDate}T${slot.startTime}:00`);
        } else {
            // 切回「尽快送」：清空残留时段与预约锚点，避免旧值误触发预约调度
            fields.deliverySlotId = null;
            fields.deliverySlotText = null;
            fields.scheduledFor = null;
        }
        const orderId = ctx.session?.activeOrderId;
        if (!orderId) throw new UserInputError('购物车为空');
        // 与 core shop setOrderCustomFields mutation 内部实现等价（patchEntity + 保存 + OrderEvent）
        const updated = await this.orderService.updateCustomFields(ctx, orderId, fields);
        // 结算顺序解耦（P1）：配送方式可能在选楼栋/路线之前就已落账，改地址后运费会滞留旧价。
        // 仅在尚可改单的 AddingItems 下重算（ArrangingPayment 的金额已进入支付流程，Vendure 禁止再改）；
        // 若已选方式不适用于新分区/路线，则清空要求重选，避免用户按旧运费继续支付。
        if (updated.state !== 'AddingItems' || !updated.shippingLines?.length) return updated;
        const methodId = updated.shippingLines[0].shippingMethodId;
        if (methodId == null) return updated;
        const recalculated = await this.orderService.setShippingMethod(ctx, orderId, [methodId]);
        if (isGraphQlErrorResult(recalculated)) {
            await this.orderService.setShippingMethod(ctx, orderId, []);
            throw new UserInputError('所选配送方式不适用于该地址/路线，请重新选择配送方式');
        }
        return recalculated;
    }
}
