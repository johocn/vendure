import { ID, RequestContext } from '@vendure/core';
import { OrderReviewService } from './order-review.service';
/** C 端：订单级评价（一单一评，送达后提交；骑手评分走 campusRateRider） */
export declare class OrderReviewShopResolver {
    private reviews;
    constructor(reviews: OrderReviewService);
    /** 本单我的评价（null=未评价）：订单详情展示入口用 */
    campusOrderReview(ctx: RequestContext, orderId: ID): Promise<import("./order-review.service").OrderReviewRow | null>;
    campusMyOrderReviews(ctx: RequestContext, skip?: number, take?: number): Promise<import("./order-review.service").OrderReviewRow[]>;
    campusSubmitOrderReview(ctx: RequestContext, orderId: ID, rating: number, tags?: string[], comment?: string): Promise<import("./order-review.service").OrderReviewRow>;
}
