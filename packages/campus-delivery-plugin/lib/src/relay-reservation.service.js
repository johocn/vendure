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
exports.RelayReservationService = exports.PRE_HANDOVER_STATUSES = exports.HANDOVER_STALE_TIERS_MIN = exports.LEG2_BUDGET_MIN = exports.RELAY_RESERVE_TTL_MIN = exports.RELAY_RESERVE_WINDOW_MIN = void 0;
exports.estimateLeg1Eta = estimateLeg1Eta;
exports.leg1LateReason = leg1LateReason;
exports.lateAttribution = lateAttribution;
exports.prepRemainingMinutes = prepRemainingMinutes;
const common_1 = require("@nestjs/common");
const core_1 = require("@vendure/core");
const campus_fulfillment_config_entity_1 = require("./campus-fulfillment-config.entity");
const capacity_service_1 = require("./capacity.service");
const feishu_notify_service_1 = require("./feishu/feishu-notify.service");
const hall_grab_service_1 = require("./hall-grab.service");
const support_service_1 = require("./support.service");
const tencent_distance_matrix_1 = require("./tencent-distance-matrix");
const route_matrix_1 = require("./route-matrix");
const rider_credit_service_1 = require("./rider-credit.service");
const rider_service_1 = require("./rider.service");
/** 接力预约放量窗口：第一段 ETA 进入该窗口才允许第二段骑手预约（plan 4.1-2） */
exports.RELAY_RESERVE_WINDOW_MIN = 15;
/** 预约有效期：超时未到货自动释放，回到公共大厅，避免长期独占运力 */
exports.RELAY_RESERVE_TTL_MIN = 15;
/** 第二段预算（分钟）：第一段截止 = 承诺送达 - 该预算，用于分段迟到归因 */
exports.LEG2_BUDGET_MIN = 15;
/** 交接点滞留升级档位（分钟）：提醒 → 改派 → 建工单（plan P0-4） */
exports.HANDOVER_STALE_TIERS_MIN = [10, 20, 30];
/** 校园骑手平均速度（m/s）：约 15km/h，仅用于 ETA 粗估（与 rider-task 同口径） */
const RIDER_SPEED_MPS = 4.2;
/** 路网系数：直线距离放大为骑行距离 */
const ROAD_FACTOR = 1.3;
/** 骑行时间兜底上限（分钟）：无坐标/路网不可用时避免 ETA 失真 */
const MAX_TRAVEL_MIN = 40;
/** 在线心跳窗口：与 CapacityService 一致 */
const ONLINE_WINDOW_MS = 5 * 60000;
/** 第一段「未到交接点」的状态集合（可被预约） */
exports.PRE_HANDOVER_STATUSES = [
    'scheduled',
    'pending_merchant',
    'accepted',
    'merchant_delivering',
    'third_party',
    'owned_dispatched',
];
/**
 * 第一段 ETA（纯函数）：now + 备餐 + 骑行时间。
 * - 预约单未到放量窗口：ETA 取 scheduledFor（不在预约窗口内会被看板过滤）；
 * - 无坐标/地图不可用：按 8 分钟兜底，source='fallback' 供报表区分口径。
 */
function estimateLeg1Eta(input) {
    const nowMs = input.now.getTime();
    const scheduled = input.scheduledFor ? new Date(input.scheduledFor) : null;
    if (scheduled && !Number.isNaN(scheduled.getTime()) && scheduled.getTime() - nowMs > 5 * 60000) {
        return { at: scheduled, source: 'slot' };
    }
    const travel = input.travelMin == null
        ? 8
        : Math.min(MAX_TRAVEL_MIN, Math.max(0, Math.round(input.travelMin)));
    const at = new Date(nowMs + Math.max(0, input.prepMin) * 60000 + travel * 60000);
    return { at, source: input.travelMin == null ? 'fallback' : 'distance' };
}
/**
 * 第一段迟到归因（纯函数）：到交接点时间晚于 leg1DueAt → 'leg1_late'，否则空串。
 * 无截止时间（历史单/未固化的在途单）不做归因，避免误判。
 */
function leg1LateReason(cf, arrivedAt) {
    const due = (cf === null || cf === void 0 ? void 0 : cf.leg1DueAt) ? new Date(cf.leg1DueAt).getTime() : NaN;
    if (!Number.isFinite(due))
        return '';
    return arrivedAt.getTime() > due ? 'leg1_late' : '';
}
/**
 * 分段迟到归因（P2-2，先只记录不自动赔付）：取货时已写 leg1_late/handover_wait 的保留原判，
 * 否则送达晚于 leg2DueAt 记为 leg2_late。仅 R1/R2 接力单参与；非接力/无截止返回空串。
 */
function lateAttribution(cf, deliveredAt) {
    var _a, _b;
    const route = String((_a = cf === null || cf === void 0 ? void 0 : cf.fulfillmentRoute) !== null && _a !== void 0 ? _a : '');
    if (route !== 'R1' && route !== 'R2')
        return '';
    const existing = String((_b = cf === null || cf === void 0 ? void 0 : cf.leg1LateReason) !== null && _b !== void 0 ? _b : '');
    if (existing === 'leg1_late' || existing === 'handover_wait' || existing === 'leg2_late')
        return existing;
    const due = (cf === null || cf === void 0 ? void 0 : cf.leg2DueAt) ? new Date(cf.leg2DueAt).getTime() : NaN;
    if (!Number.isFinite(due))
        return '';
    return deliveredAt.getTime() > due ? 'leg2_late' : '';
}
/** 第一段剩余备餐时间（分钟）：按当前履约状态折算，粗粒度但可解释 */
function prepRemainingMinutes(cf, cfg) {
    var _a, _b;
    const total = Math.max(10, Number((_a = cfg === null || cfg === void 0 ? void 0 : cfg.deliveryMinutes) !== null && _a !== void 0 ? _a : 40));
    // 备餐总时长 = 总配送时长 - 第二段预算 - 第一段骑行预留（8min），限制在 3~30min
    const prepTotal = Math.max(3, Math.min(30, total - exports.LEG2_BUDGET_MIN - 8));
    switch (String((_b = cf === null || cf === void 0 ? void 0 : cf.hallStatus) !== null && _b !== void 0 ? _b : '')) {
        case 'pending_merchant':
        case 'scheduled':
            return prepTotal;
        case 'accepted':
            return Math.round(prepTotal / 2);
        // 已出餐/在途：只剩骑行时间
        case 'merchant_delivering':
        case 'owned_dispatched':
        case 'third_party':
            return 0;
        default:
            return Math.round(prepTotal / 2);
    }
}
/**
 * R1/R2 接力预约（P0-1/2/3）。
 *
 * 设计要点：
 * - 预约不改变 hallStatus（订单仍停在前段状态），只写 relayReservedRiderId/expireAt，对该骑手独占；
 * - 货到交接点（enterHallForHandover）时若预约有效且骑手在线 → CAS 直接指派，货到即走；
 * - 过期自动释放（每轮调度扫描），预约迟迟不来则回到公共大厅，不影响兜底链路；
 * - 所有写入都用条件 UPDATE（hallStatus 集合 + state<>'Cancelled'），与取消并发不复活订单。
 */
let RelayReservationService = class RelayReservationService {
    constructor(connection, grab, capacity, riderService, feishu, support) {
        this.connection = connection;
        this.grab = grab;
        this.capacity = capacity;
        this.riderService = riderService;
        this.feishu = feishu;
        this.support = support;
    }
    /** 预约看板：当前渠道内 ETA 进入窗口、尚无有效预约的 R1/R2 单 + 本人已预约单 */
    async board(ctx) {
        var _a, _b, _c;
        // 看板只读：低信用分骑手仍可查看在途相关接力单；预约入口 reserve 才校验可接新单资格
        const rider = await this.riderService.requireApprovedRider(ctx);
        const now = new Date();
        const cfg = await this.connection
            .getRepository(ctx, campus_fulfillment_config_entity_1.CampusFulfillmentConfig)
            .findOne({ where: { channelId: ctx.channelId } });
        const candidates = await this.connection
            .getRepository(ctx, core_1.Order)
            .createQueryBuilder('order')
            .leftJoin('order.channels', 'channel')
            .where('channel.id = :ch', { ch: ctx.channelId })
            .andWhere('order.customFields.fulfillmentRoute IN (:...routes)', { routes: ['R1', 'R2'] })
            .andWhere('order.customFields.hallStatus IN (:...statuses)', { statuses: exports.PRE_HANDOVER_STATUSES })
            .andWhere('order.state != :cancelled', { cancelled: 'Cancelled' })
            .orderBy('order.createdAt', 'ASC')
            .limit(60)
            .getMany();
        const riderId = String(rider.id);
        const rows = [];
        for (const o of candidates) {
            const cf = ((_a = o.customFields) !== null && _a !== void 0 ? _a : {});
            // 已被其他骑手有效预约：不进入公共预约看板（过期后下一轮自动出现）
            const reservedBy = String((_b = cf.relayReservedRiderId) !== null && _b !== void 0 ? _b : '');
            const expireAt = cf.relayReserveExpireAt ? new Date(cf.relayReserveExpireAt).getTime() : 0;
            if (reservedBy && reservedBy !== riderId && expireAt > now.getTime())
                continue;
            const eta = await this.computeLeg1Eta(ctx, o, cfg, now);
            if (!eta)
                continue;
            const isMine = reservedBy === riderId && expireAt > now.getTime();
            // 公共单：只有 ETA 进入窗口才展示；本人预约单始终展示（含已到货待取）
            if (!isMine && eta.at.getTime() - now.getTime() > exports.RELAY_RESERVE_WINDOW_MIN * 60000)
                continue;
            rows.push(this.toBoardRow(ctx, o, eta, { isMine, reservedRiderId: reservedBy, expireAt }));
        }
        // 已预约且货已到（hallStatus='open'）的本人单：卡片要停留到取货完成
        const arrived = await this.connection
            .getRepository(ctx, core_1.Order)
            .createQueryBuilder('order')
            .leftJoin('order.channels', 'channel')
            .where('channel.id = :ch', { ch: ctx.channelId })
            .andWhere('order.customFields.hallStatus = :s', { s: 'open' })
            .andWhere('order.customFields.fulfillmentRoute IN (:...routes)', { routes: ['R1', 'R2'] })
            .andWhere('order.customFields.relayReservedRiderId = :rid', { rid: riderId })
            .andWhere('order.customFields.handoverAt IS NOT NULL')
            .andWhere('order.state != :cancelled', { cancelled: 'Cancelled' })
            .orderBy('order.customFields.handoverAt', 'ASC')
            .limit(20)
            .getMany();
        for (const o of arrived) {
            if (rows.some(r => String(r.id) === String(o.id)))
                continue;
            const cf = ((_c = o.customFields) !== null && _c !== void 0 ? _c : {});
            rows.push(this.toBoardRow(ctx, o, { at: new Date(cf.handoverAt), source: 'distance' }, {
                isMine: true,
                reservedRiderId: riderId,
                expireAt: cf.relayReserveExpireAt ? new Date(cf.relayReserveExpireAt).getTime() : 0,
            }));
        }
        return rows.sort((a, b) => {
            // 已预约优先（骑手自己的单置顶），其次按 ETA 升序
            if (a.reservedByMe !== b.reservedByMe)
                return a.reservedByMe ? -1 : 1;
            return a.etaAt.getTime() - b.etaAt.getTime();
        });
    }
    /** 预约（骑手侧）：校验窗口 + 独占写；已预约他人且未过期直接拒绝 */
    async reserve(ctx, orderId) {
        var _a, _b, _c, _d, _e;
        const rider = await this.riderService.assertApprovedRider(ctx);
        const order = await this.connection.getRepository(ctx, core_1.Order).findOne({
            where: { id: orderId },
            relations: ['channels'],
        });
        if (!order)
            throw new core_1.UserInputError('订单不存在');
        if (!((_a = order.channels) !== null && _a !== void 0 ? _a : []).some(c => Number(c.id) === Number(ctx.channelId))) {
            throw new core_1.UserInputError('订单不属于当前店铺');
        }
        const cf = ((_b = order.customFields) !== null && _b !== void 0 ? _b : {});
        if (!['R1', 'R2'].includes(String((_c = cf.fulfillmentRoute) !== null && _c !== void 0 ? _c : ''))) {
            throw new core_1.UserInputError('该订单不是接力配送单');
        }
        if (cf.handoverAt)
            throw new core_1.UserInputError('货已到交接点，请直接在大厅接单');
        if (!exports.PRE_HANDOVER_STATUSES.includes(String((_d = cf.hallStatus) !== null && _d !== void 0 ? _d : ''))) {
            throw new core_1.UserInputError('订单当前状态不可预约');
        }
        const now = new Date();
        const riderId = String(rider.id);
        const reservedBy = String((_e = cf.relayReservedRiderId) !== null && _e !== void 0 ? _e : '');
        const expireAt = cf.relayReserveExpireAt ? new Date(cf.relayReserveExpireAt).getTime() : 0;
        if (reservedBy && reservedBy !== riderId && expireAt > now.getTime()) {
            throw new core_1.UserInputError('该订单已被其他骑手预约');
        }
        if (reservedBy === riderId && expireAt > now.getTime()) {
            return { ok: true, expireAt: new Date(expireAt) }; // 幂等：重复点击不延长有效期
        }
        const cfg = await this.connection
            .getRepository(ctx, campus_fulfillment_config_entity_1.CampusFulfillmentConfig)
            .findOne({ where: { channelId: ctx.channelId } });
        const eta = await this.computeLeg1Eta(ctx, order, cfg, now);
        if (!eta)
            throw new core_1.UserInputError('订单第一段已结束，无法预约');
        if (eta.at.getTime() - now.getTime() > exports.RELAY_RESERVE_WINDOW_MIN * 60000) {
            throw new core_1.UserInputError('还没到预约时间，请稍后再试');
        }
        const nextExpire = new Date(now.getTime() + exports.RELAY_RESERVE_TTL_MIN * 60000);
        // 条件写：状态仍在前段 + 未取消 + 未被其他骑手有效预约（并发抢同一预约只允许一人成功）
        const out = await this.connection.rawConnection.query('UPDATE "order" SET "customFieldsRelayreservedriderid" = $2, "customFieldsRelayreservedat" = $3, '
            + '"customFieldsRelayreserveexpireat" = $4, "customFieldsLeg1etaat" = $5, "customFieldsLeg1etasource" = $6 '
            + 'WHERE id = $1 AND COALESCE("customFieldsHallstatus", \'\') = ANY($7::text[]) '
            + 'AND "state" <> \'Cancelled\' '
            + 'AND ("customFieldsRelayreservedriderid" IS NULL '
            + 'OR "customFieldsRelayreservedriderid" = $2 '
            + 'OR "customFieldsRelayreserveexpireat" IS NULL '
            + 'OR "customFieldsRelayreserveexpireat" < now()) RETURNING id', [Number(orderId), riderId, now, nextExpire, eta.at, eta.source, exports.PRE_HANDOVER_STATUSES]);
        const rows = Array.isArray(out) && Array.isArray(out[0]) ? out[0] : out;
        const ok = Array.isArray(rows) && rows.length > 0;
        if (!ok)
            throw new core_1.UserInputError('订单状态已变更或已被其他骑手预约，请刷新后重试');
        core_1.Logger.info(`订单 ${order.code} 已被骑手 ${riderId} 预约接力（ETA ${eta.at.toISOString()}）`, 'CampusRelay');
        return { ok: true, expireAt: nextExpire };
    }
    /** 释放预约（骑手主动放弃 / 过期释放 / 货到时骑手不在线）：只清预约字段，不动 hallStatus */
    async release(ctx, orderId, reason = 'manual') {
        const cleared = await this.clearReservation(Number(orderId));
        if (cleared)
            core_1.Logger.info(`订单 #${orderId} 接力预约已释放（${reason}）`, 'CampusRelay');
        return cleared;
    }
    /** 预约骑手主动放弃（校验归属） */
    async releaseByRider(ctx, orderId) {
        var _a, _b;
        const rider = await this.riderService.assertApprovedRider(ctx);
        const order = await this.connection.getRepository(ctx, core_1.Order).findOne({ where: { id: orderId } });
        const cf = ((_a = order === null || order === void 0 ? void 0 : order.customFields) !== null && _a !== void 0 ? _a : {});
        if (!order || String((_b = cf.relayReservedRiderId) !== null && _b !== void 0 ? _b : '') !== String(rider.id)) {
            throw new core_1.UserInputError('当前订单不是你的预约');
        }
        if (cf.handoverAt)
            throw new core_1.UserInputError('货已到交接点，请直接取货');
        await this.clearReservation(Number(orderId));
        return { ok: true };
    }
    /**
     * 货到即派（P0-3）：enterHallForHandover 成功后调用。
     * 预约有效 + 骑手仍在线 → CAS 指派（复用 HallGrabService，交接码/通知/信用规则一致）；
     * 预约失效/骑手离线 → 清预约并落回公共大厅，由大厅/强派兜底。
     */
    async assignReservedOnArrival(ctx, orderId) {
        var _a, _b, _c, _d;
        const order = await this.connection.getRepository(ctx, core_1.Order).findOne({ where: { id: orderId } });
        if (!order)
            return false;
        const cf = ((_a = order.customFields) !== null && _a !== void 0 ? _a : {});
        if (String((_b = cf.hallStatus) !== null && _b !== void 0 ? _b : '') !== 'open')
            return false;
        const riderId = Number((_c = cf.relayReservedRiderId) !== null && _c !== void 0 ? _c : NaN);
        if (!Number.isFinite(riderId) || !riderId)
            return false;
        const expireAt = cf.relayReserveExpireAt ? new Date(cf.relayReserveExpireAt).getTime() : 0;
        if (!expireAt || expireAt < Date.now()) {
            await this.clearReservation(orderId, 'expired_on_arrival');
            return false;
        }
        const online = await this.isRiderOnline(ctx, riderId);
        if (!online) {
            await this.clearReservation(orderId, 'rider_offline_on_arrival');
            void ((_d = this.feishu) === null || _d === void 0 ? void 0 : _d.pushEvent('alert', '预约骑手离线，接力单回大厅', `订单 ${order.code} 货已到交接点，但预约骑手 #${riderId} 已离线，已释放预约回抢单大厅。`, order.code, `relay_offline:${order.code}`));
            return false;
        }
        const ok = await this.grab.grabByRider(ctx, orderId, { id: riderId });
        if (!ok)
            return false;
        await this.casWrite(ctx, orderId, ['grabbed'], { relayAcceptedAt: new Date() });
        core_1.Logger.info(`订单 ${order.code} 货到即派：预约骑手 ${riderId} 直接接手`, 'CampusRelay');
        return true;
    }
    /** 过期预约自动释放（调度每轮调用；跨渠道，幂等） */
    async expireReservations() {
        const out = await this.connection.rawConnection.query('UPDATE "order" SET "customFieldsRelayreservedriderid" = NULL, "customFieldsRelayreserveexpireat" = NULL '
            + 'WHERE "customFieldsRelayreserveexpireat" IS NOT NULL '
            + 'AND "customFieldsRelayreserveexpireat" < now() '
            // 已被接手的预约不清（relayAcceptedAt 留存，用于兑现率口径）
            + 'AND "customFieldsRelayacceptedat" IS NULL '
            + 'AND "customFieldsHandoverat" IS NULL '
            + 'AND COALESCE("customFieldsHallstatus", \'\') <> \'grabbed\' '
            + 'AND "state" <> \'Cancelled\' RETURNING id');
        const rows = Array.isArray(out) && Array.isArray(out[0]) ? out[0] : out;
        const n = Array.isArray(rows) ? rows.length : 0;
        if (n)
            core_1.Logger.info(`释放过期接力预约 ${n} 单`, 'CampusRelay');
        return n;
    }
    /**
     * 交接点滞留升级（P0-4）：货到 10/20/30 分钟无人取。
     * 10min：群告警 + 重推预约骑手；20min：仍未取则强派在线骑手；30min：建异常工单交人工。
     */
    async sweepHandoverStale(ctx, cfg) {
        var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k;
        const now = Date.now();
        const orders = await this.connection
            .getRepository(ctx, core_1.Order)
            .createQueryBuilder('order')
            .leftJoin('order.channels', 'channel')
            .where('channel.id = :ch', { ch: ctx.channelId })
            .andWhere('order.customFields.hallStatus = :s', { s: 'open' })
            .andWhere('order.customFields.fulfillmentRoute IN (:...routes)', { routes: ['R1', 'R2'] })
            .andWhere('order.customFields.handoverAt IS NOT NULL')
            .andWhere('order.state != :cancelled', { cancelled: 'Cancelled' })
            .andWhere('order.customFields.handoverAt < :t', {
            t: new Date(now - exports.HANDOVER_STALE_TIERS_MIN[0] * 60000),
        })
            .orderBy('order.customFields.handoverAt', 'ASC')
            .limit(50)
            .getMany();
        let handled = 0;
        for (const o of orders) {
            const cf = ((_a = o.customFields) !== null && _a !== void 0 ? _a : {});
            const handoverAt = new Date(cf.handoverAt).getTime();
            const waitMin = Math.floor((now - handoverAt) / 60000);
            const level = this.staleLevel(waitMin);
            const prev = Number((_b = cf.relayStaleLevel) !== null && _b !== void 0 ? _b : 0);
            if (level <= prev)
                continue;
            try {
                if (level === 1) {
                    void ((_c = this.feishu) === null || _c === void 0 ? void 0 : _c.pushEvent('alert', '交接点滞留 10 分钟', `订单 ${o.code} 已到 ${(_d = cf.handoverPointName) !== null && _d !== void 0 ? _d : '校园交接点'} ${waitMin} 分钟仍无人取货，`
                        + `${cf.relayReservedRiderId ? `预约骑手 #${cf.relayReservedRiderId} 未取` : '无预约骑手'}，请关注。`, o.code, `handover_stale10:${o.code}`));
                    void ((_e = this.feishu) === null || _e === void 0 ? void 0 : _e.pushRiderGrab(o.code));
                }
                if (level === 2) {
                    const rider = await this.pickRelayRider(ctx);
                    if (rider) {
                        const assigned = await this.grab.grabByRider(ctx, o.id, rider);
                        if (assigned) {
                            core_1.Logger.warn(`订单 ${o.code} 滞留 ${waitMin}min，已强派骑手 ${rider.id}`, 'CampusRelay');
                        }
                    }
                    void ((_f = this.feishu) === null || _f === void 0 ? void 0 : _f.pushEvent('alert', '交接点滞留 20 分钟，升级调度', `订单 ${o.code} 在交接点滞留 ${waitMin} 分钟，${rider ? `已尝试改派骑手 #${rider.id}` : '当前无在线骑手可改派'}。`, o.code, `handover_stale20:${o.code}`));
                }
                if (level === 3) {
                    await ((_g = this.support) === null || _g === void 0 ? void 0 : _g.createSystemTicket(ctx, {
                        dedupeKey: `handover_stale_ticket:${o.code}`,
                        orderCode: o.code,
                        orderId: Number(o.id),
                        category: 'delivery',
                        source: 'handover_stale',
                        content: `订单 ${o.code} 在 ${(_h = cf.handoverPointName) !== null && _h !== void 0 ? _h : '校园交接点'} 滞留 ${waitMin} 分钟仍未取货，请人工介入核实。`,
                        channelId: ctx.channelId,
                    }));
                    void ((_j = this.feishu) === null || _j === void 0 ? void 0 : _j.pushEvent('exception', '交接点滞留 30 分钟，转人工', `订单 ${o.code} 交接点滞留 ${waitMin} 分钟，已建工单交人工处理。`, o.code, o.code));
                }
                await this.casWrite(ctx, Number(o.id), ['open'], { relayStaleLevel: level });
                handled += 1;
            }
            catch (e) {
                core_1.Logger.warn(`交接点滞留升级失败 order=${o.code}: ${(_k = e === null || e === void 0 ? void 0 : e.message) !== null && _k !== void 0 ? _k : e}`, 'CampusRelay');
            }
        }
        return handled;
    }
    /** 计算并落库第一段 ETA（看板/预约/推送共用）；已到交接点返回 null */
    async computeLeg1Eta(ctx, order, cfg, now = new Date()) {
        var _a;
        const cf = ((_a = order.customFields) !== null && _a !== void 0 ? _a : {});
        if (cf.handoverAt)
            return null;
        const prepMin = prepRemainingMinutes(cf, cfg);
        const travelMin = await this.travelMinutes(cf, cfg);
        const scheduledFor = cf.scheduledFor ? new Date(cf.scheduledFor) : null;
        const eta = estimateLeg1Eta({ now, prepMin, travelMin, scheduledFor });
        // 落库（只写 ETA 两列）：看板、报表与骑手卡片共用同一口径
        await this.connection.getRepository(ctx, core_1.Order).update(order.id, {
            customFields: { leg1EtaAt: eta.at, leg1EtaSource: eta.source },
        }).catch(() => undefined);
        return eta;
    }
    /** 商家→交接点骑行时间（分钟）：腾讯路网优先，失败回退直线 × 路网系数；无坐标返回 null */
    async travelMinutes(cf, cfg) {
        var _a, _b;
        const store = (_a = this.point(cf.storeLat, cf.storeLng)) !== null && _a !== void 0 ? _a : this.point(cfg === null || cfg === void 0 ? void 0 : cfg.storeLat, cfg === null || cfg === void 0 ? void 0 : cfg.storeLng);
        const point = this.point(cf.handoverPointLat, cf.handoverPointLng);
        if (!store || !point)
            return null;
        let meters = (0, route_matrix_1.haversineMeters)(store, point) * ROAD_FACTOR;
        try {
            const matrix = await (0, tencent_distance_matrix_1.tencentDistanceMatrix)([store, point]);
            const d = (_b = matrix === null || matrix === void 0 ? void 0 : matrix[0]) === null || _b === void 0 ? void 0 : _b[1];
            if (d != null && Number.isFinite(d) && d > 0)
                meters = d;
        }
        catch (_c) {
            // 地图不可用：保持直线兜底
        }
        return meters / RIDER_SPEED_MPS / 60;
    }
    point(lat, lng) {
        const la = Number(lat);
        const ln = Number(lng);
        if (!Number.isFinite(la) || !Number.isFinite(ln) || (la === 0 && ln === 0))
            return null;
        return { lat: la, lng: ln };
    }
    toBoardRow(ctx, order, eta, meta) {
        var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m;
        const cf = ((_a = order.customFields) !== null && _a !== void 0 ? _a : {});
        return {
            id: order.id,
            code: order.code,
            total: order.total,
            shipping: order.shipping,
            createdAt: order.createdAt,
            channelId: String(ctx.channelId),
            channelName: String((_c = (_b = ctx.channel) === null || _b === void 0 ? void 0 : _b.code) !== null && _c !== void 0 ? _c : ''),
            etaAt: eta.at,
            etaSource: eta.source,
            expiresAt: meta.expireAt ? new Date(meta.expireAt) : null,
            handoverPointName: (_d = cf.handoverPointName) !== null && _d !== void 0 ? _d : null,
            handoverPointAddress: (_e = cf.handoverPointAddress) !== null && _e !== void 0 ? _e : null,
            handoverPointLat: (_f = cf.handoverPointLat) !== null && _f !== void 0 ? _f : null,
            handoverPointLng: (_g = cf.handoverPointLng) !== null && _g !== void 0 ? _g : null,
            handoverSlot: (_h = cf.handoverSlot) !== null && _h !== void 0 ? _h : null,
            tip: (_j = cf.tip) !== null && _j !== void 0 ? _j : 0,
            buildingId: (_k = cf.buildingId) !== null && _k !== void 0 ? _k : null,
            campusZone: (_l = cf.campusZone) !== null && _l !== void 0 ? _l : null,
            fulfillmentRoute: (_m = cf.fulfillmentRoute) !== null && _m !== void 0 ? _m : null,
            reservedByMe: meta.isMine,
            reservedByOther: !!meta.reservedRiderId && !meta.isMine && meta.expireAt > Date.now(),
            arrived: !!cf.handoverAt,
        };
    }
    staleLevel(waitMin) {
        if (waitMin >= exports.HANDOVER_STALE_TIERS_MIN[2])
            return 3;
        if (waitMin >= exports.HANDOVER_STALE_TIERS_MIN[1])
            return 2;
        if (waitMin >= exports.HANDOVER_STALE_TIERS_MIN[0])
            return 1;
        return 0;
    }
    /** 改派对象：在线、信用达标、当前无在途单的骑手优先 */
    async pickRelayRider(ctx) {
        const riders = (await this.capacity.listOnlineRiders(ctx))
            .filter(r => { var _a, _b; return Number((_b = (_a = r.customFields) === null || _a === void 0 ? void 0 : _a.riderCredit) !== null && _b !== void 0 ? _b : 100) >= rider_credit_service_1.CREDIT_LIMIT; });
        return riders.length ? { id: riders[0].id } : null;
    }
    async isRiderOnline(ctx, riderId) {
        var _a;
        const rider = await this.connection.getRepository(ctx, core_1.Customer).findOne({
            where: { id: riderId },
        });
        const cf = ((_a = rider === null || rider === void 0 ? void 0 : rider.customFields) !== null && _a !== void 0 ? _a : {});
        const at = cf.riderOnlineAt ? new Date(cf.riderOnlineAt).getTime() : 0;
        return cf.riderStatus === 'approved' && !!at && Date.now() - at <= ONLINE_WINDOW_MS;
    }
    /** 清预约（不动 hallStatus）：仅清未接手（relayAcceptedAt 为空）的预约 */
    async clearReservation(orderId, reason = 'manual') {
        const out = await this.connection.rawConnection.query('UPDATE "order" SET "customFieldsRelayreservedriderid" = NULL, "customFieldsRelayreserveexpireat" = NULL '
            + 'WHERE id = $1 AND "customFieldsRelayacceptedat" IS NULL RETURNING id', [orderId]);
        const rows = Array.isArray(out) && Array.isArray(out[0]) ? out[0] : out;
        if (Array.isArray(rows) && rows.length && reason !== 'manual') {
            core_1.Logger.info(`订单 #${orderId} 预约释放原因：${reason}`, 'CampusRelay');
        }
        return Array.isArray(rows) && rows.length > 0;
    }
    /** 条件写（CAS）：只允许 hallStatus 在 from 集合内且未取消的订单更新 */
    async casWrite(_ctx, orderId, from, patch) {
        const entries = Object.entries(patch).filter(([, v]) => v !== undefined);
        if (!entries.length)
            return false;
        const col = (field) => `"customFields${field.charAt(0).toUpperCase()}${field.slice(1).toLowerCase()}"`;
        const sets = entries.map(([k], i) => `${col(k)} = $${i + 2}`).join(', ');
        const values = entries.map(([, v]) => v);
        const out = await this.connection.rawConnection.query(`UPDATE "order" SET ${sets} `
            + `WHERE id = $1 AND COALESCE("customFieldsHallstatus", '') = ANY($${entries.length + 2}::text[]) `
            + 'AND "state" <> \'Cancelled\' RETURNING id', [orderId, ...values, from]);
        const rows = Array.isArray(out) && Array.isArray(out[0]) ? out[0] : out;
        return Array.isArray(rows) && rows.length > 0;
    }
};
exports.RelayReservationService = RelayReservationService;
exports.RelayReservationService = RelayReservationService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [core_1.TransactionalConnection,
        hall_grab_service_1.HallGrabService,
        capacity_service_1.CapacityService,
        rider_service_1.RiderService,
        feishu_notify_service_1.FeishuNotifyService,
        support_service_1.SupportService])
], RelayReservationService);
//# sourceMappingURL=relay-reservation.service.js.map