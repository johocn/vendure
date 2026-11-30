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
exports.RelayStatsService = void 0;
exports.percentile = percentile;
exports.handoverWaitSecOf = handoverWaitSecOf;
exports.isHandoverLost = isHandoverLost;
exports.aggregateRelayStats = aggregateRelayStats;
const common_1 = require("@nestjs/common");
const core_1 = require("@vendure/core");
const campus_fulfillment_config_entity_1 = require("./campus-fulfillment-config.entity");
const campus_time_1 = require("./campus-time");
const delivery_stats_service_1 = require("./delivery-stats.service");
const DEFAULT_GRACE_MIN = 10;
const DEFAULT_CHANNEL_CODE = '__default_channel__';
const UNKNOWN_POINT = '未分配交接点';
const round1 = (n) => Math.round(n * 10) / 10;
const minOf = (sec) => round1(sec / 60);
const rateOf = (hit, scored) => (scored > 0 ? round1((hit / scored) * 100) : 0);
function msOf(v) {
    if (v == null || String(v).trim() === '')
        return NaN;
    const d = v instanceof Date ? v : new Date(v);
    return d.getTime();
}
/** 最近秩百分位（P50/P95）：样本为空返回 0，单位毫秒 */
function percentile(values, p) {
    if (!values.length)
        return 0;
    const sorted = [...values].sort((a, b) => a - b);
    const rank = Math.ceil((p / 100) * sorted.length) - 1;
    return sorted[Math.min(sorted.length - 1, Math.max(0, rank))];
}
/** 交接等待秒数：优先用落库值（取货时写入），历史单回退 pickedUpAt - handoverAt */
function handoverWaitSecOf(cf) {
    var _a;
    const stored = Number((_a = cf === null || cf === void 0 ? void 0 : cf.handoverWaitSec) !== null && _a !== void 0 ? _a : NaN);
    if (Number.isFinite(stored) && stored >= 0)
        return stored;
    const arrived = msOf(cf === null || cf === void 0 ? void 0 : cf.handoverAt);
    const picked = msOf(cf === null || cf === void 0 ? void 0 : cf.pickedUpAt);
    if (!Number.isFinite(arrived) || !Number.isFinite(picked))
        return null;
    return Math.max(0, Math.round((picked - arrived) / 1000));
}
/** 交接类异常（P1-6 新增类型） */
function isHandoverLost(cf) {
    var _a;
    const type = String((_a = cf === null || cf === void 0 ? void 0 : cf.exceptionType) !== null && _a !== void 0 ? _a : '');
    return type === 'handover_lost' || type === 'handover_wrong';
}
function lateKeyOf(cf) {
    var _a;
    const reason = String((_a = cf === null || cf === void 0 ? void 0 : cf.leg1LateReason) !== null && _a !== void 0 ? _a : '');
    if (reason === 'leg1_late' || reason === 'handover_wait' || reason === 'leg2_late')
        return reason;
    return 'none';
}
/**
 * R1 接力专项看板聚合（P2-3，纯函数便于单测）。
 * 口径：
 * - 接力单 = 窗口内未取消且 fulfillmentRoute ∈ R1/R2；
 * - 第一段准时 = handoverAt ≤ leg1DueAt（无截止的历史单不计分）；
 * - 交接等待 = handoverWaitSec（缺失用 pickedUpAt-handoverAt）；
 * - 第二段准时 = deliveredAt ≤ leg2DueAt + 渠道宽限；
 * - 预约覆盖 = relayReservedAt 非空 / 已到交接点（handoverAt 非空）单；兑现 = relayAcceptedAt 非空 / 已预约；
 * - 丢餐率 = exceptionType ∈ handover_lost/handover_wrong / 接力单；
 * - 单均成本 = riderEarning 均值（第二段分成，单位分）。
 */
function aggregateRelayStats(args) {
    var _a, _b, _c, _d, _e, _f, _g;
    const { orders: rawOrders, graceByChannel, windowStart, range } = args;
    const orders = rawOrders.filter(o => o.state !== 'Cancelled');
    const emptyBucket = () => ({
        orders: 0, leg1Scored: 0, leg1OnTime: 0, leg2Scored: 0, leg2OnTime: 0, lost: 0, waits: [],
    });
    const byPoint = new Map();
    const byHour = new Map();
    const bucketOf = (map, key) => {
        let b = map.get(key);
        if (!b) {
            b = emptyBucket();
            map.set(key, b);
        }
        return b;
    };
    let leg1Scored = 0, leg1OnTime = 0, leg2Scored = 0, leg2OnTime = 0;
    let reserved = 0, fulfilled = 0, lost = 0, costSum = 0, costN = 0;
    const waitsAll = [];
    const lateBreakdown = { leg1Late: 0, handoverWait: 0, leg2Late: 0, none: 0 };
    for (const o of orders) {
        const cf = ((_a = o.customFields) !== null && _a !== void 0 ? _a : {});
        const ch = (_c = ((_b = o.channels) !== null && _b !== void 0 ? _b : []).find(c => c.code !== DEFAULT_CHANNEL_CODE)) !== null && _c !== void 0 ? _c : ((_d = o.channels) !== null && _d !== void 0 ? _d : [])[0];
        const chId = ch ? Number(ch.id) : 0;
        const graceMs = ((_e = graceByChannel.get(chId)) !== null && _e !== void 0 ? _e : DEFAULT_GRACE_MIN) * 60000;
        const point = String((_f = cf.handoverPointName) !== null && _f !== void 0 ? _f : '').trim() || UNKNOWN_POINT;
        const pb = bucketOf(byPoint, point);
        pb.orders++;
        // 第一段准时
        const arrivedAt = msOf(cf.handoverAt);
        const leg1Due = msOf(cf.leg1DueAt);
        if (Number.isFinite(arrivedAt) && Number.isFinite(leg1Due)) {
            leg1Scored++;
            pb.leg1Scored++;
            if (arrivedAt <= leg1Due) {
                leg1OnTime++;
                pb.leg1OnTime++;
            }
        }
        // 交接等待
        const waitSec = handoverWaitSecOf(cf);
        if (waitSec != null) {
            waitsAll.push(waitSec);
            pb.waits.push(waitSec);
        }
        // 第二段准时
        const deliveredAt = msOf(cf.deliveredAt);
        const leg2Due = msOf(cf.leg2DueAt);
        if (Number.isFinite(deliveredAt) && Number.isFinite(leg2Due)) {
            leg2Scored++;
            pb.leg2Scored++;
            if (deliveredAt <= leg2Due + graceMs) {
                leg2OnTime++;
                pb.leg2OnTime++;
            }
        }
        // 预约覆盖/兑现
        if (cf.relayReservedAt != null && String(cf.relayReservedAt).trim() !== '') {
            reserved++;
            if (cf.relayAcceptedAt != null && String(cf.relayAcceptedAt).trim() !== '')
                fulfilled++;
        }
        // 丢失/错拿
        if (isHandoverLost(cf)) {
            lost++;
            pb.lost++;
        }
        // 单均成本（仅送达单有分成）
        const earning = Number((_g = cf.riderEarning) !== null && _g !== void 0 ? _g : NaN);
        if (Number.isFinite(earning) && Number.isFinite(deliveredAt)) {
            costSum += earning;
            costN++;
        }
        // 迟到归因（只统计送达单，未送达还在途不归因）
        if (Number.isFinite(deliveredAt)) {
            const key = lateKeyOf(cf);
            if (key === 'leg1_late')
                lateBreakdown.leg1Late++;
            else if (key === 'handover_wait')
                lateBreakdown.handoverWait++;
            else if (key === 'leg2_late')
                lateBreakdown.leg2Late++;
            else
                lateBreakdown.none++;
        }
        // 时段下钻：按入厅时间（缺失回退 createdAt）归到校园小时
        const hourAnchor = msOf(cf.handoverAt);
        const at = Number.isFinite(hourAnchor) ? hourAnchor : msOf(o.createdAt);
        if (Number.isFinite(at))
            bucketOf(byHour, (0, campus_time_1.campusHour)(at)).orders++;
    }
    return {
        range,
        windowStart: new Date(windowStart),
        kpis: {
            relayOrders: orders.length,
            leg1OnTimeRate: rateOf(leg1OnTime, leg1Scored),
            handoverWaitP50: minOf(percentile(waitsAll, 50)),
            handoverWaitP95: minOf(percentile(waitsAll, 95)),
            leg2OnTimeRate: rateOf(leg2OnTime, leg2Scored),
            reserveCoverage: rateOf(reserved, orders.length),
            reserveFulfillRate: rateOf(fulfilled, reserved),
            lostRate: rateOf(lost, orders.length),
            avgRelayCostFen: costN > 0 ? Math.round(costSum / costN) : 0,
        },
        lateBreakdown,
        byPoint: [...byPoint.entries()]
            .map(([handoverPoint, b]) => ({
            handoverPoint,
            orders: b.orders,
            leg1OnTimeRate: rateOf(b.leg1OnTime, b.leg1Scored),
            handoverWaitP50: minOf(percentile(b.waits, 50)),
            handoverWaitP95: minOf(percentile(b.waits, 95)),
            leg2OnTimeRate: rateOf(b.leg2OnTime, b.leg2Scored),
            lostRate: rateOf(b.lost, b.orders),
        }))
            .sort((a, b) => b.orders - a.orders),
        byHour: [...byHour.entries()]
            .map(([hour, b]) => ({ hour, orders: b.orders, handoverWaitP50: minOf(percentile(b.waits, 50)) }))
            .sort((a, b) => a.hour - b.hour),
    };
}
let RelayStatsService = class RelayStatsService {
    constructor(connection) {
        this.connection = connection;
    }
    async stats(ctx, rangeInput) {
        const range = (0, delivery_stats_service_1.normalizeRange)(rangeInput);
        const now = Date.now();
        const windowStart = (0, delivery_stats_service_1.windowStartOf)(range, now);
        // 租户隔离与配送看板一致：非平台超管只看本渠道
        const qb = this.connection
            .getRepository(ctx, core_1.Order)
            .createQueryBuilder('order')
            .leftJoinAndSelect('order.channels', 'channel')
            .where('order.createdAt >= :ws', { ws: new Date(windowStart) })
            .andWhere('order.state != :st', { st: 'Cancelled' })
            .andWhere('order.customFields.hallStatus IS NOT NULL')
            .andWhere('order.customFields.fulfillmentRoute IN (:...routes)', { routes: ['R1', 'R2'] });
        if (!ctx.userHasPermissions([core_1.Permission.SuperAdmin])) {
            qb.andWhere('channel.id = :ch', { ch: ctx.channelId });
        }
        const orders = (await qb.getMany());
        const configs = await this.connection.getRepository(ctx, campus_fulfillment_config_entity_1.CampusFulfillmentConfig).find();
        const graceByChannel = new Map(configs.map(c => [Number(c.channelId), c.timeoutGraceMinutes]));
        const payload = aggregateRelayStats({ orders, graceByChannel, windowStart, now, range });
        core_1.Logger.info(`relay stats range=${range} orders=${payload.kpis.relayOrders} `
            + `waitP50=${payload.kpis.handoverWaitP50}min leg2OnTime=${payload.kpis.leg2OnTimeRate}%`, 'CampusRelayStats');
        return payload;
    }
};
exports.RelayStatsService = RelayStatsService;
exports.RelayStatsService = RelayStatsService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [core_1.TransactionalConnection])
], RelayStatsService);
//# sourceMappingURL=relay-stats.service.js.map