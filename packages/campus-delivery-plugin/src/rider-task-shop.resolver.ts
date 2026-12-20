import { Args, Int, Mutation, Query, Resolver } from '@nestjs/graphql';
import { Allow, Ctx, ID, Permission, RequestContext } from '@vendure/core';
import { R2MarkService } from './r2-mark.service';
import { HallGrabService } from './hall-grab.service';
import { HallService } from './hall.service';
import { RiderTaskService } from './rider-task.service';
import { OrderFulfillmentService } from './order-fulfillment.service';
import { RelayReservationService } from './relay-reservation.service';
import { RiderService } from './rider.service';

@Resolver()
export class RiderTaskShopResolver {
    constructor(
        private riderTaskService: RiderTaskService,
        private r2Mark: R2MarkService,
        private hall: HallService,
        private hallGrab: HallGrabService,
        private relay: RelayReservationService,
        private fulfillment: OrderFulfillmentService,
        private riderService: RiderService,
    ) {}

    /** 统一履约状态投影（P0）：状态机 + 时间线 + ETA + 骑手 + 行动标记，仅下单人本人可查 */
    @Query()
    @Allow(Permission.Authenticated)
    async orderFulfillment(@Ctx() ctx: RequestContext, @Args('orderId') orderId: ID) {
        return this.fulfillment.snapshot(ctx, orderId);
    }

    /** 接力预约看板（P0）：第一段 ETA 进入 15 分钟窗口的 R1/R2 单 + 本人已预约单 */
    @Query()
    @Allow(Permission.Authenticated)
    async campusRelayBoard(@Ctx() ctx: RequestContext) {
        return this.relay.board(ctx);
    }

    /** 自营任务池（骑手端自营入口）：跨营业渠道 owned_pool 单。
     * 只读入口：审核通过即可查看；接自营单（acceptOwned）才校验可接新单资格。 */
    @Query()
    @Allow(Permission.Authenticated)
    async campusOwnedPoolAll(@Ctx() ctx: RequestContext) {
        await this.riderService.requireApprovedRider(ctx);
        return this.hallGrab.ownedPoolAll(ctx);
    }

    /** 需登录骑手：service 内部 requireApprovedRider（审核通过即可读任务），信用分不足不影响在途任务。 */
    @Query()
    @Allow(Permission.Authenticated)
    async campusMyTasks(@Ctx() ctx: RequestContext, @Args('status', { nullable: true }) status?: string) {
        return this.riderTaskService.myTasks(ctx, status);
    }

    /** 骑手侧顾客联系方式（号码保护）：仅本单骑手可查，返回 display/callable 而非真实号 */
    @Query()
    @Allow(Permission.Authenticated)
    async campusRiderCustomerContact(@Ctx() ctx: RequestContext, @Args('orderId') orderId: ID) {
        return this.riderTaskService.customerContact(ctx, orderId);
    }

    /** 送达前 COD 应收金额（分）：仅本单骑手可查，非 COD 单 required=false */
    @Query()
    @Allow(Permission.Authenticated)
    async campusRiderCodInfo(@Ctx() ctx: RequestContext, @Args('orderId') orderId: ID) {
        return this.riderTaskService.codInfo(ctx, orderId);
    }

    /** 需登录：仅下单人本人可查（service 内归属校验） */
    @Query()
    @Allow(Permission.Authenticated)
    async campusOrderRider(@Ctx() ctx: RequestContext, @Args('orderId') orderId: ID) {
        return this.riderTaskService.orderRider(ctx, orderId);
    }

    /** 交接码：仅本单骑手可查（R1/R2 第二段起送必填），未指派/已送达返回 null */
    @Query()
    @Allow(Permission.Authenticated)
    async campusTaskHandoverCode(@Ctx() ctx: RequestContext, @Args('orderId') orderId: ID) {
        return this.riderTaskService.handoverCode(ctx, orderId);
    }

    /** 开始配送：接力单（R1/R2）需传交接码；争议/滞留单需传取货照片（P1-6）。 */
    @Mutation()
    @Allow(Permission.Authenticated)
    async campusStartTask(
        @Ctx() ctx: RequestContext,
        @Args('orderId') orderId: ID,
        @Args('code', { nullable: true }) code?: string,
        @Args('photos', { nullable: true, type: () => [String] }) photos?: string[],
    ) {
        return this.riderTaskService.start(ctx, orderId, code, photos);
    }

    /** 同交接点批量取货（P1-3）：逐单校验交接码，返回逐单结果（单条失败不影响其余） */
    @Mutation()
    @Allow(Permission.Authenticated)
    async campusBatchStartTasks(
        @Ctx() ctx: RequestContext,
        @Args('orders') orders: Array<{ orderId: ID; code?: string }>,
    ) {
        return this.riderTaskService.batchStart(ctx, orders ?? []);
    }

    /** 转单回大厅；已取货必须拍照交接。错误语义：未登录/非本人 ForbiddenError，状态/缺照片 UserInputError。 */
    @Mutation()
    @Allow(Permission.Authenticated)
    async campusTransferTask(
        @Ctx() ctx: RequestContext,
        @Args('orderId') orderId: ID,
        @Args('photos') photos: string[],
        @Args('note', { nullable: true }) note?: string,
    ) {
        return this.riderTaskService.transfer(ctx, orderId, photos, note);
    }

    /** 骑手接自营任务：owned_pool → owned_dispatched 并绑定本人（含渠道归属校验）。 */
    @Mutation()
    @Allow(Permission.Authenticated)
    async campusRiderAcceptOwned(@Ctx() ctx: RequestContext, @Args('orderId') orderId: ID) {
        return this.riderTaskService.acceptOwnedTask(ctx, orderId);
    }

    /** 自营单送达：R1/R2 到校园交接点入厅接力；R3 直送学生（拍照 + 分成）。 */
    @Mutation()
    @Allow(Permission.Authenticated)
    async campusRiderOwnedArrived(
        @Ctx() ctx: RequestContext,
        @Args('orderId') orderId: ID,
        @Args('photos', { nullable: true, type: () => [String] }) photos?: string[],
        @Args('note', { nullable: true }) note?: string,
    ) {
        return this.riderTaskService.ownedArrived(ctx, orderId, photos, note);
    }

    @Mutation()
    @Allow(Permission.Authenticated)
    async campusDeliverTask(
        @Ctx() ctx: RequestContext,
        @Args('orderId') orderId: ID,
        @Args('photos') photos: string[],
        @Args('note', { nullable: true }) note?: string,
        @Args({ name: 'cashAmount', type: () => Int, nullable: true }) cashAmount?: number,
    ) {
        return this.riderTaskService.deliver(ctx, orderId, photos, note, cashAmount);
    }

    /** 预约接力（P0）：订单保持前段状态、对该骑手独占；货到交接点后自动转为指派 */
    @Mutation()
    @Allow(Permission.Authenticated)
    async campusReserveRelay(@Ctx() ctx: RequestContext, @Args('orderId') orderId: ID) {
        return this.relay.reserve(ctx, orderId);
    }

    /** 释放本人接力预约（货到前有效；货已到需直接取货或转单） */
    @Mutation()
    @Allow(Permission.Authenticated)
    async campusReleaseRelay(@Ctx() ctx: RequestContext, @Args('orderId') orderId: ID) {
        const res = await this.relay.releaseByRider(ctx, orderId);
        return !!res.ok;
    }

    /** 骑手位置上报（配送中 10s 一次）：本人 + assigned/in_progress 才写，送达/转单由 service 清除。 */
    @Mutation()
    @Allow(Permission.Authenticated)
    async campusRiderReportLocation(
        @Ctx() ctx: RequestContext,
        @Args('orderId') orderId: ID,
        @Args('lat') lat: number,
        @Args('lng') lng: number,
    ) {
        return this.riderTaskService.reportLocation(ctx, orderId, lat, lng);
    }

    @Mutation()
    @Allow(Permission.Authenticated)
    async campusReportException(
        @Ctx() ctx: RequestContext,
        @Args('orderId') orderId: ID,
        @Args('type') type: string,
        @Args('photos') photos: string[],
        @Args('note', { nullable: true }) note?: string,
    ) {
        return this.riderTaskService.reportException(ctx, orderId, type, photos, note);
    }

    /** R2 快递单到校确认：本人 + fulfillmentRoute='R2'，service 内校验，违规抛 Forbidden/UserInputError。 */
    @Mutation()
    @Allow(Permission.Authenticated)
    async campusMarkArrived(@Ctx() ctx: RequestContext, @Args('orderId') orderId: ID) {
        return this.r2Mark.markArrived(ctx, orderId);
    }

    /** R5 顾客侧重发交接码：订单归属校验在 service，仅待交接订单可重发（同单 10 分钟限流）。 */
    @Mutation()
    @Allow(Permission.Authenticated)
    async campusResendHandoverCode(@Ctx() ctx: RequestContext, @Args('orderId') orderId: ID) {
        return this.hall.resendHandoverCodeForCustomer(ctx, Number(orderId));
    }

    /** A3 骑手侧重发交接码：仅本单骑手、已派单未取餐可重发（同单 3 分钟限频）。 */
    @Mutation()
    @Allow(Permission.Authenticated)
    async campusRiderResendHandoverCode(@Ctx() ctx: RequestContext, @Args('orderId') orderId: ID) {
        return this.riderTaskService.resendHandoverCode(ctx, orderId);
    }

    /** 用户催单（plan 2.4）：状态/频率校验在 service，标记 urged=true + urgedAt。 */
    @Mutation()
    @Allow(Permission.Authenticated)
    async campusUrgeOrder(@Ctx() ctx: RequestContext, @Args('orderId') orderId: ID) {
        return this.riderTaskService.urgeOrder(ctx, orderId);
    }
}
