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
Object.defineProperty(exports, "__esModule", { value: true });
exports.CampusRoutePlanService = void 0;
const common_1 = require("@nestjs/common");
const core_1 = require("@vendure/core");
const rider_service_1 = require("./rider.service");
const rider_ops_service_1 = require("./rider-ops.service");
const route_plan_1 = require("./route-plan");
const tencent_distance_matrix_1 = require("./tencent-distance-matrix");
const tencent_route_1 = require("./tencent-route");
/**
 * 多单路径排序（先取后送）服务。
 *
 * 取货/送达点解析直接复用 RiderOpsService.riderNav，确保排序结果与骑手手动点导航
 * 看到的目标点完全一致（含接力段位、交接点、店铺快照坐标）。
 * 任一单解析失败（状态已变化/缺坐标）只跳过该单，不影响整体规划。
 */
let CampusRoutePlanService = class CampusRoutePlanService {
    constructor(connection, riderService, riderOps) {
        this.connection = connection;
        this.riderService = riderService;
        this.riderOps = riderOps;
    }
    async planForRider(ctx, opts = {}) {
        var _a, _b, _c, _d, _e, _f;
        // 路线规划属于在途履约（我的任务排序/全程导航），不因信用分或合规阻断而失败
        const rider = await this.riderService.requireApprovedRider(ctx);
        const qb = this.connection
            .getRepository(ctx, core_1.Order)
            .createQueryBuilder('order')
            .where('order.customFields.deliveryStaffId = :rid', { rid: String(rider.id) })
            .andWhere('order.customFields.deliveryStatus IN (:...st)', { st: ['assigned', 'in_progress'] })
            .andWhere('order.state <> :cancelled', { cancelled: 'Cancelled' })
            .orderBy('order.createdAt', 'ASC');
        if ((_a = opts.orderIds) === null || _a === void 0 ? void 0 : _a.length) {
            const ids = opts.orderIds.map(id => Number(id)).filter(id => Number.isFinite(id));
            qb.andWhere('order.id IN (:...ids)', { ids: ids.length ? ids : [-1] });
        }
        else if (opts.groupId != null && String(opts.groupId) !== '') {
            qb.andWhere('order.customFields.routeGroupId = :gid', { gid: String(opts.groupId) });
        }
        const orders = await qb.getMany();
        const deadlineBySlot = await this.loadSlotDeadlines(orders);
        const inputs = [];
        for (const order of orders) {
            const cf = ((_b = order.customFields) !== null && _b !== void 0 ? _b : {});
            const deliveryStatus = String((_c = cf.deliveryStatus) !== null && _c !== void 0 ? _c : '');
            let nav;
            try {
                nav = await this.riderOps.riderNav(ctx, order.id);
            }
            catch (_g) {
                inputs.push({
                    orderId: String(order.id),
                    orderCode: order.code,
                    deliveryStatus,
                    leg: 1,
                    pickup: null,
                    dropoff: null,
                    pickupMissingReason: '订单状态已变化，请刷新任务列表',
                });
                continue;
            }
            const leg = Number(nav.leg) === 2 ? 2 : 1;
            const relay = leg === 2 || ['R1', 'R2'].includes(String((_d = nav.fulfillmentRoute) !== null && _d !== void 0 ? _d : ''));
            const store = toPoint(nav.storeLat, nav.storeLng, nav.storeName, nav.storeAddress, '取货店铺');
            const handover = toPoint(nav.handoverPointLat, nav.handoverPointLng, nav.handoverPointName, nav.handoverPointAddress, '交接点');
            const building = toPoint(nav.buildingLat, nav.buildingLng, nav.buildingName, nav.buildingDetail, '收货点');
            const secondLeg = leg === 2;
            const pickup = secondLeg ? handover : store;
            const dropoff = relay && !secondLeg ? handover : building;
            inputs.push({
                orderId: String(order.id),
                orderCode: order.code,
                deliveryStatus,
                leg,
                pickup,
                dropoff,
                urged: !!cf.urged,
                deadlineAt: (_f = deadlineBySlot.get(String((_e = cf.deliverySlotId) !== null && _e !== void 0 ? _e : ''))) !== null && _f !== void 0 ? _f : null,
                pickupMissingReason: secondLeg ? '接力单缺交接点坐标' : '缺取货店铺坐标',
                dropoffMissingReason: relay && !secondLeg ? '接力单缺交接点坐标' : '缺收货楼栋坐标',
            });
        }
        // 真实路网矩阵（腾讯骑行）；Key 缺失/超时/异常自动回退直线距离，不影响出结果
        const plan = await (0, route_plan_1.planRouteWithDistances)(inputs, {}, tencent_distance_matrix_1.tencentDistanceMatrix);
        await this.persistSeq(ctx, orders, plan);
        return plan;
    }
    /**
     * 全程路线折线：先按先取后送排序，再把停靠点串成一条完整路径。
     * 腾讯骑行不支持多途经点，按相邻停靠点逐段拼接；任一段失败回退直线连线。
     */
    async trackForRider(ctx, opts = {}) {
        const plan = await this.planForRider(ctx, opts);
        const stops = plan.stops.map(stop => ({ lat: stop.lat, lng: stop.lng }));
        if (stops.length < 2)
            return { points: stops, source: 'straight' };
        const polyline = await (0, tencent_route_1.tencentRoutePolyline)(stops);
        if (polyline && polyline.length >= 2)
            return { points: polyline, source: 'tencent' };
        return { points: stops, source: 'straight' };
    }
    /** 顺序回写：任务列表按 pickupSeq/dropoffSeq 排序；跳过/已完成的单置空，避免残留旧顺序 */
    async persistSeq(ctx, orders, plan) {
        var _a, _b, _c;
        const pickup = new Map();
        const dropoff = new Map();
        for (const stop of plan.stops) {
            for (const op of stop.ops) {
                if (op.kind === 'pickup')
                    pickup.set(op.orderId, stop.seq);
                else
                    dropoff.set(op.orderId, stop.seq);
            }
        }
        try {
            const repo = this.connection.getRepository(ctx, core_1.Order);
            for (const order of orders) {
                const cf = ((_a = order.customFields) !== null && _a !== void 0 ? _a : {});
                const p = (_b = pickup.get(String(order.id))) !== null && _b !== void 0 ? _b : null;
                const d = (_c = dropoff.get(String(order.id))) !== null && _c !== void 0 ? _c : null;
                if (cf.pickupSeq === p && cf.dropoffSeq === d)
                    continue;
                await repo.update(order.id, { customFields: { pickupSeq: p, dropoffSeq: d } });
            }
        }
        catch (_d) {
            // 顺序仅用于排序展示：写入失败不影响路线结果
        }
    }
    /** 送达时段截止：delivery_slot 结束时间（Asia/Shanghai）；表缺失/查询失败则返回空表不启用约束 */
    async loadSlotDeadlines(orders) {
        var _a;
        const ids = [...new Set(orders
                .map(o => { var _a; return Number((_a = o.customFields) === null || _a === void 0 ? void 0 : _a.deliverySlotId); })
                .filter(id => Number.isInteger(id) && id > 0))];
        const deadlines = new Map();
        if (!ids.length)
            return deadlines;
        try {
            const raw = await this.connection.rawConnection.query('SELECT id, "slotDate"::text AS "slotDate", "endTime" AS "endTime" FROM delivery_slot WHERE id = ANY($1::int[])', [ids]);
            const rows = Array.isArray(raw === null || raw === void 0 ? void 0 : raw[0]) && Array.isArray(raw === null || raw === void 0 ? void 0 : raw[1]) ? raw[0] : raw;
            for (const row of rows !== null && rows !== void 0 ? rows : []) {
                const end = String((_a = row === null || row === void 0 ? void 0 : row.endTime) !== null && _a !== void 0 ? _a : '').trim();
                if (!end)
                    continue;
                const normalEnd = /^\d{2}:\d{2}$/.test(end) ? `${end}:00` : end;
                const at = Date.parse(`${String(row === null || row === void 0 ? void 0 : row.slotDate)}T${normalEnd}+08:00`);
                if (Number.isFinite(at))
                    deadlines.set(String(row === null || row === void 0 ? void 0 : row.id), at);
            }
        }
        catch (_b) {
            // delivery_slot 不存在或字段异常：只放弃时段约束，不阻断路线规划
        }
        return deadlines;
    }
};
exports.CampusRoutePlanService = CampusRoutePlanService;
exports.CampusRoutePlanService = CampusRoutePlanService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [core_1.TransactionalConnection,
        rider_service_1.RiderService,
        rider_ops_service_1.RiderOpsService])
], CampusRoutePlanService);
function toPoint(lat, lng, name, address, fallbackName) {
    const la = Number(lat);
    const ln = Number(lng);
    if (!Number.isFinite(la) || !Number.isFinite(ln) || (la === 0 && ln === 0))
        return null;
    return {
        name: String(name !== null && name !== void 0 ? name : '').trim() || fallbackName,
        address: address == null ? null : String(address),
        lat: la,
        lng: ln,
    };
}
//# sourceMappingURL=campus-route-plan.service.js.map