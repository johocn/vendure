import { Args, Query, Resolver } from '@nestjs/graphql';
import { Ctx, ID, RequestContext } from '@vendure/core';
import { ShippingProfileService } from './shipping-profile.service';
import { PickupLocation } from '../pickup/pickup-location.entity';

@Resolver()
export class ShippingProfileShopResolver {
    constructor(private service: ShippingProfileService) {}

    @Query()
    async eligibleShippingMethodsByProfile(
        @Ctx() ctx: RequestContext,
        @Args('profileIds') profileIds: ID[],
    ) {
        profileIds = await this.service.resolveEffectiveProfileIds(ctx, profileIds);
        const intersected = await this.service.getIntersectedShippingMethods(ctx, profileIds);
        if (intersected.length === 0) return [];
        return (await this.service.findShippingMethodsByIds(ctx, intersected.map(m => m.id)))
            .filter((m: any) => m.customFields?.enabled !== false);
    }

    @Query()
    async checkShippingProfileCompatibility(
        @Ctx() ctx: RequestContext,
        @Args('profileIds') profileIds: ID[],
    ) {
        profileIds = await this.service.resolveEffectiveProfileIds(ctx, profileIds);
        const methods = await this.service.getIntersectedShippingMethods(ctx, profileIds);
        return {
            compatible: methods.length > 0,
            intersectedCount: methods.length,
        };
    }

    @Query()
    async eligibleShippingMethodsWithConfig(
        @Ctx() ctx: RequestContext,
        @Args('profileIds') profileIds: ID[],
    ) {
        profileIds = await this.service.resolveEffectiveProfileIds(ctx, profileIds);
        const intersected = await this.service.getIntersectedShippingMethods(ctx, profileIds);
        if (intersected.length === 0) return [];
        const configs = new Map<string, any>();
        for (const pid of profileIds) {
            const rows = await this.service.getMethodConfigsByProfile(ctx, pid);
            // shippingMethodId 是整数 FK，而 m.id 是 Vendure 字符串 ID，必须双端 String() 化，
            // 否则 Map 键类型不一致导致 mode/pickupLocationIds 恒为 null。
            for (const r of rows) configs.set(String(r.shippingMethodId), r);
        }
        const full = await this.service.findShippingMethodsByIds(ctx, intersected.map(m => m.id));
        const enriched: any[] = [];
        for (const m of full.filter((m: any) => m.customFields?.enabled !== false)) {
            const cfg = configs.get(String(m.id));
            const pickupIds = cfg && ['pickup', 'store', 'employee'].includes(cfg.mode)
                ? await this.service.getEffectivePickupIdsForConfig(ctx, cfg)
                : null;
            enriched.push({ id: m.id, code: m.code, mode: cfg?.mode ?? null, pickupLocationIds: pickupIds, name: m.translations?.[0]?.name ?? m.code });
        }
        return enriched;
    }

    @Query()
    async resolveShippingMethodsForChannel(@Ctx() ctx: RequestContext) {
        const tenantProfiles = await this.service.findTenantProfiles(ctx);
        // 租户有自建档案 → 取启用中档案的并集（全部停用即空）；无任何自建档案 → 回退默认档案/全部可见方式
        const sourceProfiles = tenantProfiles.length > 0
            ? tenantProfiles.filter(p => p.enabled !== false)
            : undefined;
        if (sourceProfiles) {
            const result: any[] = [];
            const seen = new Set<string>();
            for (const profile of sourceProfiles) {
                const ids = (profile.shippingMethods ?? []).map(m => m.id);
                const full = await this.service.findShippingMethodsByIds(ctx, ids);
                const configs = ((profile as any).methodConfigs ?? []) as any[];
                const cm = new Map(configs.map(c => [String(c.shippingMethodId), c]));
                for (const m of full.filter((m: any) => m.customFields?.enabled !== false)) {
                    if (seen.has(String(m.id))) continue;
                    seen.add(String(m.id));
                    const cfg = cm.get(String(m.id));
                    const pickupIds = cfg && ['pickup', 'store', 'employee'].includes(cfg.mode)
                        ? await this.service.getEffectivePickupIdsForConfig(ctx, cfg)
                        : null;
                    result.push({
                        id: m.id, code: m.code,
                        mode: cfg?.mode ?? null,
                        pickupLocationIds: pickupIds,
                        name: m.translations?.[0]?.name ?? m.code,
                    });
                }
            }
            return result;
        }
        const def = await this.service.getTenantDefault(ctx);
        if (def) {
            const ids = (def.shippingMethods ?? []).map(m => m.id);
            const full = await this.service.findShippingMethodsByIds(ctx, ids);
            const configs = await this.service.getMethodConfigsByProfile(ctx, def.id as any);
            const cm = new Map(configs.map(c => [String(c.shippingMethodId), c]));
            const result: any[] = [];
            for (const m of full.filter((m: any) => m.customFields?.enabled !== false)) {
                const cfg = cm.get(String(m.id));
                const pickupIds = cfg && ['pickup', 'store', 'employee'].includes(cfg.mode)
                    ? await this.service.getEffectivePickupIdsForConfig(ctx, cfg)
                    : null;
                result.push({
                    id: m.id, code: m.code,
                    mode: cfg?.mode ?? null,
                    pickupLocationIds: pickupIds,
                    name: m.translations?.[0]?.name ?? m.code,
                });
            }
            return result;
        }
        // 无默认档案 → 返回当前可见的全部配送方式（沿用 service 既有 findAll 的租户可见过滤）
        const all = await this.service.findShippingMethodsByIds(ctx, (await this.service.findAll(ctx)).items.flatMap(s => s.shippingMethods?.map(sm => sm.id) ?? []));
        return all
            .filter((m: any) => m.customFields?.enabled !== false)
            .map((m: any) => ({ id: m.id, code: m.code, mode: null, pickupLocationIds: null, name: m.translations?.[0]?.name ?? m.code }));
    }

    /**
     * 按 Profile 交集查询允许的自提点。
     * 返回值语义：
     * - []  → 所有 Profile 都未约束自提点（前端展示全部），或交集为空（前端展示"无可用"）
     * - [locations] → 交集非空，前端仅展示这些自提点
     * 前端需配合 checkPickupLocationConstraint 查询区分两种 [] 情况
     */
    @Query()
    async eligiblePickupLocationsByProfile(
        @Ctx() ctx: RequestContext,
        @Args('profileIds') profileIds: ID[],
    ): Promise<PickupLocation[]> {
        profileIds = await this.service.resolveEffectiveProfileIds(ctx, profileIds);
        const ids = await this.service.getIntersectedPickupLocationsWithConfig(ctx, profileIds);
        if (ids === null || ids.length === 0) return [];
        return await this.service.findPickupLocationsByIds(ctx, ids);
    }

    @Query()
    async checkPickupLocationConstraint(
        @Ctx() ctx: RequestContext,
        @Args('profileIds') profileIds: ID[],
    ): Promise<boolean> {
        profileIds = await this.service.resolveEffectiveProfileIds(ctx, profileIds);
        return this.service.hasPickupLocationConstraint(ctx, profileIds);
    }
}