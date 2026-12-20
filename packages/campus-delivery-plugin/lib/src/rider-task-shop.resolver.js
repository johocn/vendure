"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.RiderTaskShopResolver = void 0;
const graphql_1 = require("@nestjs/graphql");
const core_1 = require("@vendure/core");
const r2_mark_service_1 = require("./r2-mark.service");
const hall_grab_service_1 = require("./hall-grab.service");
const hall_service_1 = require("./hall.service");
const rider_task_service_1 = require("./rider-task.service");
const order_fulfillment_service_1 = require("./order-fulfillment.service");
const relay_reservation_service_1 = require("./relay-reservation.service");
const rider_service_1 = require("./rider.service");
let RiderTaskShopResolver = class RiderTaskShopResolver {
    constructor(riderTaskService, r2Mark, hall, hallGrab, relay, fulfillment, riderService) {
        this.riderTaskService = riderTaskService;
        this.r2Mark = r2Mark;
        this.hall = hall;
        this.hallGrab = hallGrab;
        this.relay = relay;
        this.fulfillment = fulfillment;
        this.riderService = riderService;
    }
    /** 统一履约状态投影（P0）：状态机 + 时间线 + ETA + 骑手 + 行动标记，仅下单人本人可查 */
    async orderFulfillment(ctx, orderId) {
        return this.fulfillment.snapshot(ctx, orderId);
    }
    /** 接力预约看板（P0）：第一段 ETA 进入 15 分钟窗口的 R1/R2 单 + 本人已预约单 */
    async campusRelayBoard(ctx) {
        return this.relay.board(ctx);
    }
    /** 自营任务池（骑手端自营入口）：跨营业渠道 owned_pool 单。
     * 只读入口：审核通过即可查看；接自营单（acceptOwned）才校验可接新单资格。 */
    async campusOwnedPoolAll(ctx) {
        await this.riderService.requireApprovedRider(ctx);
        return this.hallGrab.ownedPoolAll(ctx);
    }
    /** 需登录骑手：service 内部 requireApprovedRider（审核通过即可读任务），信用分不足不影响在途任务。 */
    async campusMyTasks(ctx, status) {
        return this.riderTaskService.myTasks(ctx, status);
    }
    /** 骑手侧顾客联系方式（号码保护）：仅本单骑手可查，返回 display/callable 而非真实号 */
    async campusRiderCustomerContact(ctx, orderId) {
        return this.riderTaskService.customerContact(ctx, orderId);
    }
    /** 送达前 COD 应收金额（分）：仅本单骑手可查，非 COD 单 required=false */
    async campusRiderCodInfo(ctx, orderId) {
        return this.riderTaskService.codInfo(ctx, orderId);
    }
    /** 需登录：仅下单人本人可查（service 内归属校验） */
    async campusOrderRider(ctx, orderId) {
        return this.riderTaskService.orderRider(ctx, orderId);
    }
    /** 交接码：仅本单骑手可查（R1/R2 第二段起送必填），未指派/已送达返回 null */
    async campusTaskHandoverCode(ctx, orderId) {
        return this.riderTaskService.handoverCode(ctx, orderId);
    }
    /** 开始配送：接力单（R1/R2）需传交接码；争议/滞留单需传取货照片（P1-6）。 */
    async campusStartTask(ctx, orderId, code, photos) {
        return this.riderTaskService.start(ctx, orderId, code, photos);
    }
    /** 同交接点批量取货（P1-3）：逐单校验交接码，返回逐单结果（单条失败不影响其余） */
    async campusBatchStartTasks(ctx, orders) {
        return this.riderTaskService.batchStart(ctx, orders !== null && orders !== void 0 ? orders : []);
    }
    /** 转单回大厅；已取货必须拍照交接。错误语义：未登录/非本人 ForbiddenError，状态/缺照片 UserInputError。 */
    async campusTransferTask(ctx, orderId, photos, note) {
        return this.riderTaskService.transfer(ctx, orderId, photos, note);
    }
    /** 骑手接自营任务：owned_pool → owned_dispatched 并绑定本人（含渠道归属校验）。 */
    async campusRiderAcceptOwned(ctx, orderId) {
        return this.riderTaskService.acceptOwnedTask(ctx, orderId);
    }
    /** 自营单送达：R1/R2 到校园交接点入厅接力；R3 直送学生（拍照 + 分成）。 */
    async campusRiderOwnedArrived(ctx, orderId, photos, note) {
        return this.riderTaskService.ownedArrived(ctx, orderId, photos, note);
    }
    async campusDeliverTask(ctx, orderId, photos, note, cashAmount) {
        return this.riderTaskService.deliver(ctx, orderId, photos, note, cashAmount);
    }
    /** 预约接力（P0）：订单保持前段状态、对该骑手独占；货到交接点后自动转为指派 */
    async campusReserveRelay(ctx, orderId) {
        return this.relay.reserve(ctx, orderId);
    }
    /** 释放本人接力预约（货到前有效；货已到需直接取货或转单） */
    async campusReleaseRelay(ctx, orderId) {
        const res = await this.relay.releaseByRider(ctx, orderId);
        return !!res.ok;
    }
    /** 骑手位置上报（配送中 10s 一次）：本人 + assigned/in_progress 才写，送达/转单由 service 清除。 */
    async campusRiderReportLocation(ctx, orderId, lat, lng) {
        return this.riderTaskService.reportLocation(ctx, orderId, lat, lng);
    }
    async campusReportException(ctx, orderId, type, photos, note) {
        return this.riderTaskService.reportException(ctx, orderId, type, photos, note);
    }
    /** R2 快递单到校确认：本人 + fulfillmentRoute='R2'，service 内校验，违规抛 Forbidden/UserInputError。 */
    async campusMarkArrived(ctx, orderId) {
        return this.r2Mark.markArrived(ctx, orderId);
    }
    /** R5 顾客侧重发交接码：订单归属校验在 service，仅待交接订单可重发（同单 10 分钟限流）。 */
    async campusResendHandoverCode(ctx, orderId) {
        return this.hall.resendHandoverCodeForCustomer(ctx, Number(orderId));
    }
    /** A3 骑手侧重发交接码：仅本单骑手、已派单未取餐可重发（同单 3 分钟限频）。 */
    async campusRiderResendHandoverCode(ctx, orderId) {
        return this.riderTaskService.resendHandoverCode(ctx, orderId);
    }
    /** 用户催单（plan 2.4）：状态/频率校验在 service，标记 urged=true + urgedAt。 */
    async campusUrgeOrder(ctx, orderId) {
        return this.riderTaskService.urgeOrder(ctx, orderId);
    }
};
exports.RiderTaskShopResolver = RiderTaskShopResolver;
__decorate([
    (0, graphql_1.Query)(),
    (0, core_1.Allow)(core_1.Permission.Authenticated),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)('orderId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext, Object]),
    __metadata("design:returntype", Promise)
], RiderTaskShopResolver.prototype, "orderFulfillment", null);
__decorate([
    (0, graphql_1.Query)(),
    (0, core_1.Allow)(core_1.Permission.Authenticated),
    __param(0, (0, core_1.Ctx)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext]),
    __metadata("design:returntype", Promise)
], RiderTaskShopResolver.prototype, "campusRelayBoard", null);
__decorate([
    (0, graphql_1.Query)(),
    (0, core_1.Allow)(core_1.Permission.Authenticated),
    __param(0, (0, core_1.Ctx)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext]),
    __metadata("design:returntype", Promise)
], RiderTaskShopResolver.prototype, "campusOwnedPoolAll", null);
__decorate([
    (0, graphql_1.Query)(),
    (0, core_1.Allow)(core_1.Permission.Authenticated),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)('status', { nullable: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext, String]),
    __metadata("design:returntype", Promise)
], RiderTaskShopResolver.prototype, "campusMyTasks", null);
__decorate([
    (0, graphql_1.Query)(),
    (0, core_1.Allow)(core_1.Permission.Authenticated),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)('orderId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext, Object]),
    __metadata("design:returntype", Promise)
], RiderTaskShopResolver.prototype, "campusRiderCustomerContact", null);
__decorate([
    (0, graphql_1.Query)(),
    (0, core_1.Allow)(core_1.Permission.Authenticated),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)('orderId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext, Object]),
    __metadata("design:returntype", Promise)
], RiderTaskShopResolver.prototype, "campusRiderCodInfo", null);
__decorate([
    (0, graphql_1.Query)(),
    (0, core_1.Allow)(core_1.Permission.Authenticated),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)('orderId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext, Object]),
    __metadata("design:returntype", Promise)
], RiderTaskShopResolver.prototype, "campusOrderRider", null);
__decorate([
    (0, graphql_1.Query)(),
    (0, core_1.Allow)(core_1.Permission.Authenticated),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)('orderId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext, Object]),
    __metadata("design:returntype", Promise)
], RiderTaskShopResolver.prototype, "campusTaskHandoverCode", null);
__decorate([
    (0, graphql_1.Mutation)(),
    (0, core_1.Allow)(core_1.Permission.Authenticated),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)('orderId')),
    __param(2, (0, graphql_1.Args)('code', { nullable: true })),
    __param(3, (0, graphql_1.Args)('photos', { nullable: true, type: () => [String] })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext, Object, String, Array]),
    __metadata("design:returntype", Promise)
], RiderTaskShopResolver.prototype, "campusStartTask", null);
__decorate([
    (0, graphql_1.Mutation)(),
    (0, core_1.Allow)(core_1.Permission.Authenticated),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)('orders')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext,
        Array]),
    __metadata("design:returntype", Promise)
], RiderTaskShopResolver.prototype, "campusBatchStartTasks", null);
__decorate([
    (0, graphql_1.Mutation)(),
    (0, core_1.Allow)(core_1.Permission.Authenticated),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)('orderId')),
    __param(2, (0, graphql_1.Args)('photos')),
    __param(3, (0, graphql_1.Args)('note', { nullable: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext, Object, Array, String]),
    __metadata("design:returntype", Promise)
], RiderTaskShopResolver.prototype, "campusTransferTask", null);
__decorate([
    (0, graphql_1.Mutation)(),
    (0, core_1.Allow)(core_1.Permission.Authenticated),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)('orderId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext, Object]),
    __metadata("design:returntype", Promise)
], RiderTaskShopResolver.prototype, "campusRiderAcceptOwned", null);
__decorate([
    (0, graphql_1.Mutation)(),
    (0, core_1.Allow)(core_1.Permission.Authenticated),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)('orderId')),
    __param(2, (0, graphql_1.Args)('photos', { nullable: true, type: () => [String] })),
    __param(3, (0, graphql_1.Args)('note', { nullable: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext, Object, Array, String]),
    __metadata("design:returntype", Promise)
], RiderTaskShopResolver.prototype, "campusRiderOwnedArrived", null);
__decorate([
    (0, graphql_1.Mutation)(),
    (0, core_1.Allow)(core_1.Permission.Authenticated),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)('orderId')),
    __param(2, (0, graphql_1.Args)('photos')),
    __param(3, (0, graphql_1.Args)('note', { nullable: true })),
    __param(4, (0, graphql_1.Args)({ name: 'cashAmount', type: () => graphql_1.Int, nullable: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext, Object, Array, String, Number]),
    __metadata("design:returntype", Promise)
], RiderTaskShopResolver.prototype, "campusDeliverTask", null);
__decorate([
    (0, graphql_1.Mutation)(),
    (0, core_1.Allow)(core_1.Permission.Authenticated),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)('orderId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext, Object]),
    __metadata("design:returntype", Promise)
], RiderTaskShopResolver.prototype, "campusReserveRelay", null);
__decorate([
    (0, graphql_1.Mutation)(),
    (0, core_1.Allow)(core_1.Permission.Authenticated),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)('orderId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext, Object]),
    __metadata("design:returntype", Promise)
], RiderTaskShopResolver.prototype, "campusReleaseRelay", null);
__decorate([
    (0, graphql_1.Mutation)(),
    (0, core_1.Allow)(core_1.Permission.Authenticated),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)('orderId')),
    __param(2, (0, graphql_1.Args)('lat')),
    __param(3, (0, graphql_1.Args)('lng')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext, Object, Number, Number]),
    __metadata("design:returntype", Promise)
], RiderTaskShopResolver.prototype, "campusRiderReportLocation", null);
__decorate([
    (0, graphql_1.Mutation)(),
    (0, core_1.Allow)(core_1.Permission.Authenticated),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)('orderId')),
    __param(2, (0, graphql_1.Args)('type')),
    __param(3, (0, graphql_1.Args)('photos')),
    __param(4, (0, graphql_1.Args)('note', { nullable: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext, Object, String, Array, String]),
    __metadata("design:returntype", Promise)
], RiderTaskShopResolver.prototype, "campusReportException", null);
__decorate([
    (0, graphql_1.Mutation)(),
    (0, core_1.Allow)(core_1.Permission.Authenticated),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)('orderId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext, Object]),
    __metadata("design:returntype", Promise)
], RiderTaskShopResolver.prototype, "campusMarkArrived", null);
__decorate([
    (0, graphql_1.Mutation)(),
    (0, core_1.Allow)(core_1.Permission.Authenticated),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)('orderId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext, Object]),
    __metadata("design:returntype", Promise)
], RiderTaskShopResolver.prototype, "campusResendHandoverCode", null);
__decorate([
    (0, graphql_1.Mutation)(),
    (0, core_1.Allow)(core_1.Permission.Authenticated),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)('orderId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext, Object]),
    __metadata("design:returntype", Promise)
], RiderTaskShopResolver.prototype, "campusRiderResendHandoverCode", null);
__decorate([
    (0, graphql_1.Mutation)(),
    (0, core_1.Allow)(core_1.Permission.Authenticated),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)('orderId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext, Object]),
    __metadata("design:returntype", Promise)
], RiderTaskShopResolver.prototype, "campusUrgeOrder", null);
exports.RiderTaskShopResolver = RiderTaskShopResolver = __decorate([
    (0, graphql_1.Resolver)(),
    __metadata("design:paramtypes", [rider_task_service_1.RiderTaskService,
        r2_mark_service_1.R2MarkService,
        hall_service_1.HallService,
        hall_grab_service_1.HallGrabService,
        relay_reservation_service_1.RelayReservationService,
        order_fulfillment_service_1.OrderFulfillmentService,
        rider_service_1.RiderService])
], RiderTaskShopResolver);
//# sourceMappingURL=rider-task-shop.resolver.js.map