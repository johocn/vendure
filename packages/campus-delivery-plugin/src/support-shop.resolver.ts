import { Args, ID as GqlID, Mutation, Query, Resolver } from '@nestjs/graphql';
import { Allow, Ctx, ID, Permission, RequestContext } from '@vendure/core';
import { CampusRoutePlanService } from './campus-route-plan.service';
import { RiderOpsService } from './rider-ops.service';
import { SupportService } from './support.service';

/** C 端：客服工单 / 骑手申诉 / 骑手评分 / 我的班次 / 配送导航 */
@Resolver()
export class SupportShopResolver {
    constructor(
        private support: SupportService,
        private riderOps: RiderOpsService,
        private routePlan: CampusRoutePlanService,
    ) {}

    @Query()
    @Allow(Permission.Authenticated)
    async campusMySupportTickets(
        @Ctx() ctx: RequestContext,
        @Args({ name: 'skip', type: () => Number, nullable: true }) skip?: number,
        @Args({ name: 'take', type: () => Number, nullable: true }) take?: number,
    ) {
        return this.support.myTickets(ctx, skip, take);
    }

    @Mutation()
    @Allow(Permission.Authenticated)
    async campusCreateSupportTicket(
        @Ctx() ctx: RequestContext,
        @Args('category') category: string,
        @Args('content') content: string,
        @Args({ name: 'images', type: () => [String], nullable: true }) images?: string[],
        @Args({ name: 'orderCode', type: () => String, nullable: true }) orderCode?: string,
    ) {
        return this.support.createTicket(ctx, { category, content, images, orderCode });
    }

    @Query()
    @Allow(Permission.Authenticated)
    async campusMyRiderAppeals(
        @Ctx() ctx: RequestContext,
        @Args({ name: 'skip', type: () => Number, nullable: true }) skip?: number,
        @Args({ name: 'take', type: () => Number, nullable: true }) take?: number,
    ) {
        return this.support.myAppeals(ctx, skip, take);
    }

    @Mutation()
    @Allow(Permission.Authenticated)
    async campusCreateRiderAppeal(
        @Ctx() ctx: RequestContext,
        @Args('reason') reason: string,
        @Args({ name: 'orderId', type: () => GqlID, nullable: true }) orderId?: ID,
        @Args({ name: 'images', type: () => [String], nullable: true }) images?: string[],
    ) {
        return this.support.createAppeal(ctx, { orderId, reason, images });
    }

    @Query()
    @Allow(Permission.Authenticated)
    async campusMyRiderRating(@Ctx() ctx: RequestContext) {
        return this.riderOps.ratingStats(ctx);
    }

    /** 骑手自己的评价明细（P3-3）：均分之外的逐条评分/标签/留言 */
    @Query()
    @Allow(Permission.Authenticated)
    async campusMyRiderReviews(
        @Ctx() ctx: RequestContext,
        @Args({ name: 'skip', type: () => Number, nullable: true }) skip?: number,
        @Args({ name: 'take', type: () => Number, nullable: true }) take?: number,
    ) {
        return this.riderOps.myReviews(ctx, skip, take);
    }

    @Mutation()
    @Allow(Permission.Authenticated)
    async campusRateRider(
        @Ctx() ctx: RequestContext,
        @Args('orderId') orderId: ID,
        @Args('rating') rating: number,
        @Args({ name: 'tags', type: () => [String], nullable: true }) tags?: string[],
        @Args({ name: 'comment', type: () => String, nullable: true }) comment?: string,
    ) {
        const row = await this.riderOps.createReview(ctx, orderId, rating, tags, comment);
        return { ok: true, rating: row.rating };
    }

    @Query()
    @Allow(Permission.Authenticated)
    async campusMyShifts(
        @Ctx() ctx: RequestContext,
        @Args({ name: 'from', type: () => String, nullable: true }) from?: string,
        @Args({ name: 'to', type: () => String, nullable: true }) to?: string,
    ) {
        return this.riderOps.myShifts(ctx, from, to);
    }

    @Query()
    @Allow(Permission.Authenticated)
    async campusRiderNav(@Ctx() ctx: RequestContext, @Args('orderId') orderId: ID) {
        return this.riderOps.riderNav(ctx, orderId);
    }

    /** 多单路径排序（先取后送）：不传参=当前骑手全部在途单；可按路线组或指定订单规划 */
    @Query()
    @Allow(Permission.Authenticated)
    async campusRiderRoutePlan(
        @Ctx() ctx: RequestContext,
        @Args({ name: 'groupId', type: () => GqlID, nullable: true }) groupId?: ID,
        @Args({ name: 'orderIds', type: () => [GqlID], nullable: true }) orderIds?: ID[],
    ) {
        return this.routePlan.planForRider(ctx, { groupId, orderIds });
    }

    /** 多单全程路线折线：与路线排序同源，返回可直接绘制的多站路径 */
    @Query()
    @Allow(Permission.Authenticated)
    async campusRiderRouteTrack(
        @Ctx() ctx: RequestContext,
        @Args({ name: 'groupId', type: () => GqlID, nullable: true }) groupId?: ID,
        @Args({ name: 'orderIds', type: () => [GqlID], nullable: true }) orderIds?: ID[],
    ) {
        return this.routePlan.trackForRider(ctx, { groupId, orderIds });
    }
}
