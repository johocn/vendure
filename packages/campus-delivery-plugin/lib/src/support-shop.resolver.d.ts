import { ID, RequestContext } from '@vendure/core';
import { CampusRoutePlanService } from './campus-route-plan.service';
import { RiderOpsService } from './rider-ops.service';
import { SupportService } from './support.service';
/** C 端：客服工单 / 骑手申诉 / 骑手评分 / 我的班次 / 配送导航 */
export declare class SupportShopResolver {
    private support;
    private riderOps;
    private routePlan;
    constructor(support: SupportService, riderOps: RiderOpsService, routePlan: CampusRoutePlanService);
    campusMySupportTickets(ctx: RequestContext, skip?: number, take?: number): Promise<import("./support.entities").CampusSupportTicket[] | ({
        afterSalesRequestId: number | null;
        afterSalesState: null;
        afterSalesType: null;
        afterSalesRefundAmount: null;
        afterSalesActualRefundAmount: null;
        channelId: ID;
        customerId: number | null;
        orderCode: string | null;
        orderId: number | null;
        source: string;
        dedupeKey: string | null;
        assigneeId: number | null;
        category: string;
        content: string;
        images: string[] | null;
        status: string;
        reply: string | null;
        repliedBy: string | null;
        repliedAt: Date | null;
        id: ID;
        createdAt: Date;
        updatedAt: Date;
    } | {
        afterSalesRequestId: number | null;
        afterSalesState: any;
        afterSalesType: any;
        afterSalesRefundAmount: number | null;
        afterSalesActualRefundAmount: number | null;
        channelId: ID;
        customerId: number | null;
        orderCode: string | null;
        orderId: number | null;
        source: string;
        dedupeKey: string | null;
        assigneeId: number | null;
        category: string;
        content: string;
        images: string[] | null;
        status: string;
        reply: string | null;
        repliedBy: string | null;
        repliedAt: Date | null;
        id: ID;
        createdAt: Date;
        updatedAt: Date;
    })[]>;
    campusCreateSupportTicket(ctx: RequestContext, category: string, content: string, images?: string[], orderCode?: string): Promise<any>;
    campusMyRiderAppeals(ctx: RequestContext, skip?: number, take?: number): Promise<import("./support.entities").CampusRiderAppeal[]>;
    campusCreateRiderAppeal(ctx: RequestContext, reason: string, orderId?: ID, images?: string[]): Promise<any>;
    campusMyRiderRating(ctx: RequestContext): Promise<{
        riderCustomerId: number;
        avgRating: number;
        ratingCount: number;
    }>;
    /** 骑手自己的评价明细（P3-3）：均分之外的逐条评分/标签/留言 */
    campusMyRiderReviews(ctx: RequestContext, skip?: number, take?: number): Promise<import("./rider-ops.entities").CampusRiderReview[]>;
    campusRateRider(ctx: RequestContext, orderId: ID, rating: number, tags?: string[], comment?: string): Promise<{
        ok: boolean;
        rating: any;
    }>;
    campusMyShifts(ctx: RequestContext, from?: string, to?: string): Promise<import("./rider-ops.entities").CampusRiderShift[]>;
    campusRiderNav(ctx: RequestContext, orderId: ID): Promise<{
        orderId: ID;
        orderCode: string;
        storeId: any;
        storeName: any;
        storeAddress: any;
        storePhone: any;
        storeLat: number | null;
        storeLng: number | null;
        buildingName: string | null;
        buildingDetail: any;
        buildingLat: number | null;
        buildingLng: number | null;
        fulfillmentRoute: string | null;
        isSecondLeg: boolean;
        leg: number;
        handoverPointName: any;
        handoverPointAddress: any;
        handoverPointLat: number | null;
        handoverPointLng: number | null;
        campusZone: any;
        note: any;
        deliveryStatus: any;
    }>;
    /** 多单路径排序（先取后送）：不传参=当前骑手全部在途单；可按路线组或指定订单规划 */
    campusRiderRoutePlan(ctx: RequestContext, groupId?: ID, orderIds?: ID[]): Promise<import("./route-plan").RoutePlanResult>;
    /** 多单全程路线折线：与路线排序同源，返回可直接绘制的多站路径 */
    campusRiderRouteTrack(ctx: RequestContext, groupId?: ID, orderIds?: ID[]): Promise<import("./campus-route-plan.service").RouteTrackResult>;
}
