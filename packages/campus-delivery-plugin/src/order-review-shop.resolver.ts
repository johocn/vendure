import { Args, Mutation, Query, Resolver } from '@nestjs/graphql';
import { Allow, Ctx, ID, Permission, RequestContext } from '@vendure/core';
import { OrderReviewService } from './order-review.service';

/** C 端：订单级评价（一单一评，送达后提交；骑手评分走 campusRateRider） */
@Resolver()
export class OrderReviewShopResolver {
    constructor(private reviews: OrderReviewService) {}

    /** 本单我的评价（null=未评价）：订单详情展示入口用 */
    @Query()
    @Allow(Permission.Authenticated)
    async campusOrderReview(@Ctx() ctx: RequestContext, @Args('orderId') orderId: ID) {
        return this.reviews.getByOrder(ctx, orderId);
    }

    @Query()
    @Allow(Permission.Authenticated)
    async campusMyOrderReviews(
        @Ctx() ctx: RequestContext,
        @Args({ name: 'skip', type: () => Number, nullable: true }) skip?: number,
        @Args({ name: 'take', type: () => Number, nullable: true }) take?: number,
    ) {
        return this.reviews.myReviews(ctx, skip, take);
    }

    @Mutation()
    @Allow(Permission.Authenticated)
    async campusSubmitOrderReview(
        @Ctx() ctx: RequestContext,
        @Args('orderId') orderId: ID,
        @Args('rating') rating: number,
        @Args({ name: 'tags', type: () => [String], nullable: true }) tags?: string[],
        @Args({ name: 'comment', type: () => String, nullable: true }) comment?: string,
    ) {
        return this.reviews.submit(ctx, orderId, rating, tags, comment);
    }
}
