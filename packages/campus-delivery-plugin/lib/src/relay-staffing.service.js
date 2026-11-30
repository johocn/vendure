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
exports.RelayStaffingService = exports.RIDERS_CAPACITY_PER_HOUR = exports.STAFFING_WEEKS = void 0;
exports.campusWeekday = campusWeekday;
exports.resolveTargetDay = resolveTargetDay;
exports.aggregateStaffing = aggregateStaffing;
const common_1 = require("@nestjs/common");
const core_1 = require("@vendure/core");
const campus_time_1 = require("./campus-time");
const DAY_MS = 24 * 3600000;
/** 预测窗口：近 4 周同星期几同时段 */
exports.STAFFING_WEEKS = 4;
/** 单人小时产能（单/小时）：校园短途接力按 3 单估算，可解释且偏保守 */
exports.RIDERS_CAPACITY_PER_HOUR = 3;
/** 校园星期几（0=周日），UTC+8 固定偏移无夏令时 */
function campusWeekday(t) {
    return new Date(t + campus_time_1.CAMPUS_TZ_OFFSET_MS).getUTCDay();
}
/** 目标日期解析：缺省=明天（提前 1 天给排班建议），非法日期回退明天 */
function resolveTargetDay(input, now = Date.now()) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(input !== null && input !== void 0 ? input : '').trim());
    if (m) {
        const t = Date.parse(`${m[1]}-${m[2]}-${m[3]}T00:00:00+08:00`);
        if (Number.isFinite(t))
            return (0, campus_time_1.startOfCampusDay)(t);
    }
    return (0, campus_time_1.startOfCampusDay)(now) + DAY_MS;
}
const round1 = (n) => Math.round(n * 10) / 10;
/**
 * 驻点排班预测（P2-4，纯函数）：
 * - 只统计目标星期几的历史交接单，按「交接点 × 小时」求日均单量；
 * - 建议人数 = ceil(日均单量 / 单人小时产能)；
 * - 与已打标驻点骑手数比较得到缺口，peak 行为该点位单量最高的小时。
 */
function aggregateStaffing(args) {
    var _a, _b, _c, _d, _e, _f, _g, _h, _j;
    const weeks = Math.max(1, (_a = args.weeks) !== null && _a !== void 0 ? _a : exports.STAFFING_WEEKS);
    const capacity = Math.max(1, (_b = args.capacityPerRiderHour) !== null && _b !== void 0 ? _b : exports.RIDERS_CAPACITY_PER_HOUR);
    const sums = new Map();
    const keyOf = (point, hour) => `${point}|${hour}`;
    for (const o of args.orders) {
        const cf = (_c = o.customFields) !== null && _c !== void 0 ? _c : {};
        const raw = cf.handoverAt;
        if (raw == null || String(raw).trim() === '')
            continue;
        const at = raw instanceof Date ? raw.getTime() : new Date(raw).getTime();
        if (!Number.isFinite(at) || campusWeekday(at) !== args.targetWeekday)
            continue;
        const point = String((_d = cf.handoverPointName) !== null && _d !== void 0 ? _d : '').trim() || '未分配交接点';
        const key = keyOf(point, (0, campus_time_1.campusHour)(at));
        sums.set(key, ((_e = sums.get(key)) !== null && _e !== void 0 ? _e : 0) + 1);
    }
    const rows = [];
    for (const [key, sum] of sums) {
        const [point, hourText] = key.split('|');
        const hour = Number(hourText);
        const avg = round1(sum / weeks);
        const suggested = Math.ceil(avg / capacity);
        const tagged = Number((_f = args.ridersByPoint.get(point)) !== null && _f !== void 0 ? _f : 0);
        rows.push({
            handoverPoint: point,
            hour,
            avgOrders: avg,
            suggestedRiders: suggested,
            taggedRiders: tagged,
            gap: Math.max(0, suggested - tagged),
        });
    }
    rows.sort((a, b) => a.handoverPoint.localeCompare(b.handoverPoint) || a.hour - b.hour);
    const gaps = [];
    for (const point of new Set(rows.map(r => r.handoverPoint))) {
        const list = rows.filter(r => r.handoverPoint === point);
        const peak = list.reduce((best, r) => (r.avgOrders > best.avgOrders ? r : best), list[0]);
        const maxGap = list.reduce((m, r) => Math.max(m, r.gap), 0);
        gaps.push({
            handoverPoint: point,
            peakHour: (_g = peak === null || peak === void 0 ? void 0 : peak.hour) !== null && _g !== void 0 ? _g : 0,
            suggestedRiders: (_h = peak === null || peak === void 0 ? void 0 : peak.suggestedRiders) !== null && _h !== void 0 ? _h : 0,
            taggedRiders: (_j = peak === null || peak === void 0 ? void 0 : peak.taggedRiders) !== null && _j !== void 0 ? _j : 0,
            maxGap,
        });
    }
    gaps.sort((a, b) => b.maxGap - a.maxGap || a.handoverPoint.localeCompare(b.handoverPoint));
    return {
        weeks,
        capacityPerRiderHour: capacity,
        rows,
        gaps,
        totalGap: gaps.reduce((m, g) => Math.max(m, g.maxGap), 0),
    };
}
let RelayStaffingService = class RelayStaffingService {
    constructor(connection) {
        this.connection = connection;
    }
    /** 驻点排班建议：默认预报明天，可用 date=YYYY-MM-DD 指定 */
    async plan(ctx, dateInput) {
        var _a, _b, _c;
        const targetDay = resolveTargetDay(dateInput);
        const weekday = campusWeekday(targetDay);
        const windowStart = targetDay - exports.STAFFING_WEEKS * 7 * DAY_MS;
        const qb = this.connection
            .getRepository(ctx, core_1.Order)
            .createQueryBuilder('order')
            .leftJoin('order.channels', 'channel')
            .where('order.customFields.fulfillmentRoute IN (:...routes)', { routes: ['R1', 'R2'] })
            .andWhere('order.customFields.handoverAt IS NOT NULL')
            .andWhere('order.customFields.handoverAt >= :ws', { ws: new Date(windowStart) })
            .andWhere('order.customFields.handoverAt < :te', { te: new Date(targetDay) })
            .andWhere('order.state != :st', { st: 'Cancelled' });
        if (!ctx.userHasPermissions([core_1.Permission.SuperAdmin])) {
            qb.andWhere('channel.id = :ch', { ch: ctx.channelId });
        }
        const orders = (await qb.getMany());
        // 驻点标签骑手数（仅统计已通过审核的骑手）
        const riderQb = this.connection
            .getRepository(ctx, core_1.Customer)
            .createQueryBuilder('customer')
            .leftJoin('customer.channels', 'channel')
            .where('customer.customFields.riderStatus = :s', { s: 'approved' })
            .andWhere('customer.customFields.riderStationPoint IS NOT NULL');
        if (!ctx.userHasPermissions([core_1.Permission.SuperAdmin])) {
            riderQb.andWhere('channel.id = :ch', { ch: ctx.channelId });
        }
        const riders = await riderQb.getMany();
        const ridersByPoint = new Map();
        for (const r of riders) {
            const point = String((_b = (_a = r.customFields) === null || _a === void 0 ? void 0 : _a.riderStationPoint) !== null && _b !== void 0 ? _b : '').trim();
            if (!point)
                continue;
            ridersByPoint.set(point, ((_c = ridersByPoint.get(point)) !== null && _c !== void 0 ? _c : 0) + 1);
        }
        const plan = aggregateStaffing({ orders, targetWeekday: weekday, ridersByPoint });
        const payload = Object.assign({ targetDate: (0, campus_time_1.campusDayKey)(targetDay), weekday }, plan);
        core_1.Logger.info(`relay staffing target=${payload.targetDate} weekday=${weekday} points=${payload.gaps.length} `
            + `maxGap=${payload.totalGap}`, 'CampusRelayStaffing');
        return payload;
    }
};
exports.RelayStaffingService = RelayStaffingService;
exports.RelayStaffingService = RelayStaffingService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [core_1.TransactionalConnection])
], RelayStaffingService);
//# sourceMappingURL=relay-staffing.service.js.map