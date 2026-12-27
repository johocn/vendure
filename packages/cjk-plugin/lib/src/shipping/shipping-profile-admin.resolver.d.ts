import { ID, RequestContext } from '@vendure/core';
import { DeliveryFacetService } from './delivery-facet.service';
import { ShippingProfileService } from './shipping-profile.service';
export declare class ShippingProfileAdminResolver {
    private service;
    private deliveryFacetService;
    constructor(service: ShippingProfileService, deliveryFacetService: DeliveryFacetService);
    /**
     * facet 只是配送能力的「派生索引」，同步失败不应让档案写操作报错/回滚
     * （否则商户改一次档案就整单失败）。失败只记日志，索引由下次档案变更重建。
     */
    private syncFacetSilently;
    shippingProfiles(ctx: RequestContext, options?: any): Promise<import("@vendure/core").PaginatedList<import("./shipping-profile.entity").ShippingProfile>>;
    shippingProfile(ctx: RequestContext, id: ID): Promise<import("./shipping-profile.entity").ShippingProfile | undefined>;
    createShippingProfile(ctx: RequestContext, input: any): Promise<import("./shipping-profile.entity").ShippingProfile>;
    updateShippingProfile(ctx: RequestContext, input: any): Promise<import("./shipping-profile.entity").ShippingProfile>;
    deleteShippingProfile(ctx: RequestContext, id: ID): Promise<boolean>;
    assignShippingProfile(ctx: RequestContext, variantIds: ID[], profileId: ID): Promise<boolean>;
    setTenantDefaultShippingProfile(ctx: RequestContext, id: ID): Promise<boolean>;
    /** 租户从全局配送档案导入一份本店档案（幂等） */
    importGlobalShippingProfile(ctx: RequestContext, profileId: ID): Promise<import("./shipping-profile.entity").ShippingProfile>;
    /**
     * 手动重建本渠道的配送筛选索引（facet 只在档案写操作时维护，存量渠道需要补一次）。
     * 与档案变更时的静默同步不同，这里失败要抛错——用户是显式点「重建」。
     */
    rebuildDeliveryFacetIndex(ctx: RequestContext): Promise<boolean>;
}
