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
exports.HallShopResolver = exports.OrderDeliveryShopResolver = void 0;
const graphql_1 = require("@nestjs/graphql");
const core_1 = require("@vendure/core");
const graphql_2 = require("graphql");
const campus_config_service_1 = require("./campus-config.service");
const hall_grab_service_1 = require("./hall-grab.service");
const hall_service_1 = require("./hall.service");
const rider_earning_entity_1 = require("./rider-earning.entity");
const rider_credit_service_1 = require("./rider-credit.service");
const rider_service_1 = require("./rider.service");
let OrderDeliveryShopResolver = class OrderDeliveryShopResolver {
    constructor(config) {
        this.config = config;
    }
    /** 订单配送卡：直接读下单快照，避免在途单被后台配置变更影响 */
    async campusOrderDelivery(order) {
        var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l;
        const cf = ((_a = order.customFields) !== null && _a !== void 0 ? _a : {});
        if (!cf.deliveryPlan && !cf.thirdPartyProvider && !cf.handoverPointName)
            return null;
        return {
            deliveryPlan: (_b = cf.deliveryPlan) !== null && _b !== void 0 ? _b : null,
            handoverMode: (_c = cf.handoverMode) !== null && _c !== void 0 ? _c : null,
            provider: (_d = cf.thirdPartyProvider) !== null && _d !== void 0 ? _d : null,
            thirdPartyNo: (_e = cf.thirdPartyNo) !== null && _e !== void 0 ? _e : null,
            state: (_f = cf.thirdPartyState) !== null && _f !== void 0 ? _f : null,
            courierName: (_g = cf.thirdPartyCourierName) !== null && _g !== void 0 ? _g : null,
            courierPhone: (_h = cf.thirdPartyCourierPhone) !== null && _h !== void 0 ? _h : null,
            handoverPointName: (_j = cf.handoverPointName) !== null && _j !== void 0 ? _j : null,
            handoverPointAddress: (_k = cf.handoverPointAddress) !== null && _k !== void 0 ? _k : null,
            handoverAt: (_l = cf.handoverAt) !== null && _l !== void 0 ? _l : null,
            // 楼栋名：订单只存 buildingId，按 ID 跨渠道兜底解析
            buildingName: cf.buildingId ? await this.config.buildingNameById(cf.buildingId) : null,
        };
    }
    /** 骑手任务卡商品摘要（myTasks 查询已加载 lines.productVariant） */
    campusItemSummary(order) {
        var _a;
        const lines = ((_a = order.lines) !== null && _a !== void 0 ? _a : []);
        const text = lines
            .map(l => { var _a; return (((_a = l.productVariant) === null || _a === void 0 ? void 0 : _a.name) ? `${l.productVariant.name}×${l.quantity}` : ''); })
            .filter(Boolean)
            .join('、');
        return text || null;
    }
    /** 骑手任务卡商品总件数 */
    campusItemCount(order) {
        var _a;
        return ((_a = order.lines) !== null && _a !== void 0 ? _a : []).reduce((n, l) => n + (Number(l.quantity) || 0), 0);
    }
};
exports.OrderDeliveryShopResolver = OrderDeliveryShopResolver;
__decorate([
    (0, graphql_1.ResolveField)(),
    __param(0, (0, graphql_1.Parent)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.Order]),
    __metadata("design:returntype", Promise)
], OrderDeliveryShopResolver.prototype, "campusOrderDelivery", null);
__decorate([
    (0, graphql_1.ResolveField)(),
    __param(0, (0, graphql_1.Parent)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.Order]),
    __metadata("design:returntype", void 0)
], OrderDeliveryShopResolver.prototype, "campusItemSummary", null);
__decorate([
    (0, graphql_1.ResolveField)(),
    __param(0, (0, graphql_1.Parent)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.Order]),
    __metadata("design:returntype", void 0)
], OrderDeliveryShopResolver.prototype, "campusItemCount", null);
exports.OrderDeliveryShopResolver = OrderDeliveryShopResolver = __decorate([
    (0, graphql_1.Resolver)('Order'),
    __metadata("design:paramtypes", [campus_config_service_1.CampusConfigService])
], OrderDeliveryShopResolver);
let HallShopResolver = class HallShopResolver {
    constructor(grab, config, riderService, connection, hall, credit) {
        this.grab = grab;
        this.config = config;
        this.riderService = riderService;
        this.connection = connection;
        this.hall = hall;
        this.credit = credit;
    }
    /** grab 失败（已被抢/抢自己的/非骑手）由 service 抛 UserInputError/ForbiddenError，Vendure 转 GraphQL 错误。 */
    async campusGrabOrder(ctx, orderId) {
        return this.grab.grab(ctx, orderId);
    }
    /** 批量接单（P3-3）：勾选多单一次提交。逐单独立事务，失败不影响其余，返回逐单结果。
     * 上限 10：防止一次提交过多导致长事务/锁竞争；超限直接报错（不静默截断）。
     * 注意：同渠道内的订单才可一次提交（ctx 渠道决定班次/配置口径），跨渠道由前端分组。 */
    async campusGrabOrders(ctx, orderIds) {
        var _a;
        await this.riderService.assertApprovedRider(ctx);
        if (!(orderIds === null || orderIds === void 0 ? void 0 : orderIds.length))
            throw new core_1.UserInputError('请先选择要接的订单');
        if (orderIds.length > 10)
            throw new core_1.UserInputError('一次最多接 10 单');
        const results = [];
        const seen = new Set();
        for (const id of orderIds) {
            const key = String(id);
            if (seen.has(key))
                continue; // 前端重复勾选不重复抢
            seen.add(key);
            try {
                await this.grab.grab(ctx, id);
                results.push({ orderId: key, ok: true, message: null });
            }
            catch (e) {
                results.push({ orderId: key, ok: false, message: (_a = e === null || e === void 0 ? void 0 : e.message) !== null && _a !== void 0 ? _a : '接单失败' });
            }
        }
        return results;
    }
    /** 拒单：仅限被指派且未取货的骑手；订单回大厅 + 骑手扣分。 */
    async campusRejectAssignment(ctx, orderId) {
        return this.rejectAssignment(ctx, orderId);
    }
    async rejectAssignment(ctx, orderId) {
        // 拒单是在途履约（把已派给本人的单退回大厅），不因信用分不足被拒
        const rider = await this.riderService.requireApprovedRider(ctx);
        const order = await this.connection.getRepository(ctx, core_1.Order).findOne({ where: { id: orderId } });
        const cf = order === null || order === void 0 ? void 0 : order.customFields;
        if (!order || cf.deliveryStaffId !== String(rider.id) || cf.deliveryStatus !== 'assigned') {
            throw new core_1.UserInputError('该订单未指派给您或已取货，不能拒单');
        }
        // 回厅条件写可能失败（订单已取消/已终态）：失败时不能扣分，也不能假装成功
        const moved = await this.hall.backToHall(ctx, order.id);
        if (!moved)
            throw new core_1.UserInputError('订单已取消或已终态，无法拒单');
        await this.credit.adjust(ctx, rider.id, rider_credit_service_1.CREDIT_REJECT, 'reject_assign', order.id);
        return { backToHall: true };
    }
    async campusHall(ctx) {
        // F4 收敛信息暴露面：大厅仅对已认证骑手开放（防匿名拉取全渠道单号/金额/楼栋）。
        // 低信用分骑手仍可查看大厅（只读），抢单入口另行校验「可接新单」资格。
        await this.riderService.requireApprovedRider(ctx);
        return this.grab.hall(ctx);
    }
    /** F5 聚合大厅：一次带回全渠道 open 单（骑手端轮询从 N+1 请求降为 1 请求） */
    async campusHallAll(ctx) {
        await this.riderService.requireApprovedRider(ctx);
        return this.grab.hallAll(ctx);
    }
    /** 公开只读：选时段前预检余量 */
    async campusShopSlots(ctx) {
        return this.config.slotsForShop(ctx);
    }
    /** 写 activeOrder 的配送目标（分区/楼栋/路线/时段）：需注册登录用户，游客会话拒绝 */
    async campusSetDeliveryTarget(ctx, zoneId, buildingId, route, slotId, detail, lat, lng) {
        // 外卖业务要求注册用户购买：游客会话没有 activeUserId，直接拦截在结算写配送目标这一步
        if (!ctx.activeUserId)
            throw new core_1.UserInputError('外卖下单需先注册并登录');
        // 校内地址传校区/楼栋（R1 两段）；校外地址都不传，只传 R3 单段直送 + 送达地址文本 + 顾客标注坐标
        return this.config.setDeliveryTarget(ctx, zoneId != null ? Number(zoneId) : null, buildingId != null ? Number(buildingId) : null, route, slotId, detail, lat != null ? Number(lat) : null, lng != null ? Number(lng) : null);
    }
    async myRiderEarnings(ctx, skip, take) {
        const rider = await this.riderService.requireApprovedRider(ctx);
        const safeSkip = Math.max(0, skip !== null && skip !== void 0 ? skip : 0);
        const safeTake = Math.min(Math.max(take !== null && take !== void 0 ? take : 20, 1), 200);
        return this.connection
            .getRepository(ctx, rider_earning_entity_1.RiderEarning)
            .createQueryBuilder('earning')
            .where('earning.riderCustomerId = :id', { id: rider.id })
            .orderBy('earning.createdAt', 'DESC')
            .skip(safeSkip)
            .take(safeTake)
            .getMany();
    }
};
exports.HallShopResolver = HallShopResolver;
__decorate([
    (0, graphql_1.Mutation)(),
    (0, core_1.Allow)(core_1.Permission.Authenticated),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)('orderId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext, Object]),
    __metadata("design:returntype", Promise)
], HallShopResolver.prototype, "campusGrabOrder", null);
__decorate([
    (0, graphql_1.Mutation)(),
    (0, core_1.Allow)(core_1.Permission.Authenticated),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)({ name: 'orderIds', type: () => [graphql_2.GraphQLID] })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext, Array]),
    __metadata("design:returntype", Promise)
], HallShopResolver.prototype, "campusGrabOrders", null);
__decorate([
    (0, graphql_1.Mutation)(),
    (0, core_1.Allow)(core_1.Permission.Authenticated),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)('orderId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext, Object]),
    __metadata("design:returntype", Promise)
], HallShopResolver.prototype, "campusRejectAssignment", null);
__decorate([
    (0, graphql_1.Query)(),
    (0, core_1.Allow)(core_1.Permission.Authenticated),
    __param(0, (0, core_1.Ctx)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext]),
    __metadata("design:returntype", Promise)
], HallShopResolver.prototype, "campusHall", null);
__decorate([
    (0, graphql_1.Query)(),
    (0, core_1.Allow)(core_1.Permission.Authenticated),
    __param(0, (0, core_1.Ctx)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext]),
    __metadata("design:returntype", Promise)
], HallShopResolver.prototype, "campusHallAll", null);
__decorate([
    (0, graphql_1.Query)(),
    (0, core_1.Allow)(core_1.Permission.Public),
    __param(0, (0, core_1.Ctx)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext]),
    __metadata("design:returntype", Promise)
], HallShopResolver.prototype, "campusShopSlots", null);
__decorate([
    (0, graphql_1.Mutation)(),
    (0, core_1.Allow)(core_1.Permission.Owner),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)({ name: 'zoneId', type: () => graphql_2.GraphQLID, nullable: true })),
    __param(2, (0, graphql_1.Args)({ name: 'buildingId', type: () => graphql_2.GraphQLID, nullable: true })),
    __param(3, (0, graphql_1.Args)({ name: 'route', type: () => String, nullable: true })),
    __param(4, (0, graphql_1.Args)({ name: 'slotId', type: () => graphql_1.Int, nullable: true })),
    __param(5, (0, graphql_1.Args)({ name: 'detail', type: () => String, nullable: true })),
    __param(6, (0, graphql_1.Args)({ name: 'lat', type: () => graphql_1.Float, nullable: true })),
    __param(7, (0, graphql_1.Args)({ name: 'lng', type: () => graphql_1.Float, nullable: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext, Object, Object, String, Number, String, Number, Number]),
    __metadata("design:returntype", Promise)
], HallShopResolver.prototype, "campusSetDeliveryTarget", null);
__decorate([
    (0, graphql_1.Query)(),
    (0, core_1.Allow)(core_1.Permission.Authenticated),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)('skip', { nullable: true })),
    __param(2, (0, graphql_1.Args)('take', { nullable: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext, Number, Number]),
    __metadata("design:returntype", Promise)
], HallShopResolver.prototype, "myRiderEarnings", null);
exports.HallShopResolver = HallShopResolver = __decorate([
    (0, graphql_1.Resolver)(),
    __metadata("design:paramtypes", [hall_grab_service_1.HallGrabService,
        campus_config_service_1.CampusConfigService,
        rider_service_1.RiderService,
        core_1.TransactionalConnection,
        hall_service_1.HallService,
        rider_credit_service_1.RiderCreditService])
], HallShopResolver);
//# sourceMappingURL=hall-shop.resolver.js.map