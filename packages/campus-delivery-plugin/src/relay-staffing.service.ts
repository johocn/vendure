import { Injectable } from '@nestjs/common';
import { Customer, Logger, Order, Permission, RequestContext, TransactionalConnection } from '@vendure/core';
import { campusDayKey, campusHour, CAMPUS_TZ_OFFSET_MS, startOfCampusDay } from './campus-time';

const DAY_MS = 24 * 3600_000;
/** 预测窗口：近 4 周同星期几同时段 */
export const STAFFING_WEEKS = 4;
/** 单人小时产能（单/小时）：校园短途接力按 3 单估算，可解释且偏保守 */
export const RIDERS_CAPACITY_PER_HOUR = 3;

export interface StaffingOrderLike {
    customFields: {
        handoverAt?: Date | string | null;
        handoverPointName?: string | null;
    };
}

export interface StaffingRow {
    handoverPoint: string;
    /** 校园小时 0-23 */
    hour: number;
    /** 该星期几该时段的历史日均单量 */
    avgOrders: number;
    suggestedRiders: number;
    taggedRiders: number;
    /** 缺口 = max(0, 建议 - 已打标) */
    gap: number;
}

export interface StaffingGap {
    handoverPoint: string;
    peakHour: number;
    suggestedRiders: number;
    taggedRiders: number;
    maxGap: number;
}

export interface StaffingPlan {
    targetDate: string;
    weekday: number;
    weeks: number;
    capacityPerRiderHour: number;
    rows: StaffingRow[];
    gaps: StaffingGap[];
    /** 全点位峰值缺口（0=运力充足） */
    totalGap: number;
}

/** 校园星期几（0=周日），UTC+8 固定偏移无夏令时 */
export function campusWeekday(t: number): number {
    return new Date(t + CAMPUS_TZ_OFFSET_MS).getUTCDay();
}

/** 目标日期解析：缺省=明天（提前 1 天给排班建议），非法日期回退明天 */
export function resolveTargetDay(input?: string | null, now = Date.now()): number {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(input ?? '').trim());
    if (m) {
        const t = Date.parse(`${m[1]}-${m[2]}-${m[3]}T00:00:00+08:00`);
        if (Number.isFinite(t)) return startOfCampusDay(t);
    }
    return startOfCampusDay(now) + DAY_MS;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * 驻点排班预测（P2-4，纯函数）：
 * - 只统计目标星期几的历史交接单，按「交接点 × 小时」求日均单量；
 * - 建议人数 = ceil(日均单量 / 单人小时产能)；
 * - 与已打标驻点骑手数比较得到缺口，peak 行为该点位单量最高的小时。
 */
export function aggregateStaffing(args: {
    orders: StaffingOrderLike[];
    targetWeekday: number;
    weeks?: number;
    ridersByPoint: Map<string, number>;
    capacityPerRiderHour?: number;
}): Omit<StaffingPlan, 'targetDate' | 'weekday'> {
    const weeks = Math.max(1, args.weeks ?? STAFFING_WEEKS);
    const capacity = Math.max(1, args.capacityPerRiderHour ?? RIDERS_CAPACITY_PER_HOUR);
    const sums = new Map<string, number>();
    const keyOf = (point: string, hour: number) => `${point}|${hour}`;

    for (const o of args.orders) {
        const cf = o.customFields ?? {};
        const raw = cf.handoverAt;
        if (raw == null || String(raw).trim() === '') continue;
        const at = raw instanceof Date ? raw.getTime() : new Date(raw).getTime();
        if (!Number.isFinite(at) || campusWeekday(at) !== args.targetWeekday) continue;
        const point = String(cf.handoverPointName ?? '').trim() || '未分配交接点';
        const key = keyOf(point, campusHour(at));
        sums.set(key, (sums.get(key) ?? 0) + 1);
    }

    const rows: StaffingRow[] = [];
    for (const [key, sum] of sums) {
        const [point, hourText] = key.split('|');
        const hour = Number(hourText);
        const avg = round1(sum / weeks);
        const suggested = Math.ceil(avg / capacity);
        const tagged = Number(args.ridersByPoint.get(point) ?? 0);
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

    const gaps: StaffingGap[] = [];
    for (const point of new Set(rows.map(r => r.handoverPoint))) {
        const list = rows.filter(r => r.handoverPoint === point);
        const peak = list.reduce((best, r) => (r.avgOrders > best.avgOrders ? r : best), list[0]);
        const maxGap = list.reduce((m, r) => Math.max(m, r.gap), 0);
        gaps.push({
            handoverPoint: point,
            peakHour: peak?.hour ?? 0,
            suggestedRiders: peak?.suggestedRiders ?? 0,
            taggedRiders: peak?.taggedRiders ?? 0,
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

@Injectable()
export class RelayStaffingService {
    constructor(private connection: TransactionalConnection) {}

    /** 驻点排班建议：默认预报明天，可用 date=YYYY-MM-DD 指定 */
    async plan(ctx: RequestContext, dateInput?: string | null): Promise<StaffingPlan> {
        const targetDay = resolveTargetDay(dateInput);
        const weekday = campusWeekday(targetDay);
        const windowStart = targetDay - STAFFING_WEEKS * 7 * DAY_MS;

        const qb = this.connection
            .getRepository(ctx, Order)
            .createQueryBuilder('order')
            .leftJoin('order.channels', 'channel')
            .where('order.customFields.fulfillmentRoute IN (:...routes)', { routes: ['R1', 'R2'] })
            .andWhere('order.customFields.handoverAt IS NOT NULL')
            .andWhere('order.customFields.handoverAt >= :ws', { ws: new Date(windowStart) })
            .andWhere('order.customFields.handoverAt < :te', { te: new Date(targetDay) })
            .andWhere('order.state != :st', { st: 'Cancelled' });
        if (!ctx.userHasPermissions([Permission.SuperAdmin])) {
            qb.andWhere('channel.id = :ch', { ch: ctx.channelId as any });
        }
        const orders = (await qb.getMany()) as unknown as StaffingOrderLike[];

        // 驻点标签骑手数（仅统计已通过审核的骑手）
        const riderQb = this.connection
            .getRepository(ctx, Customer)
            .createQueryBuilder('customer')
            .leftJoin('customer.channels', 'channel')
            .where('customer.customFields.riderStatus = :s', { s: 'approved' })
            .andWhere('customer.customFields.riderStationPoint IS NOT NULL');
        if (!ctx.userHasPermissions([Permission.SuperAdmin])) {
            riderQb.andWhere('channel.id = :ch', { ch: ctx.channelId as any });
        }
        const riders = await riderQb.getMany();
        const ridersByPoint = new Map<string, number>();
        for (const r of riders) {
            const point = String((r.customFields as any)?.riderStationPoint ?? '').trim();
            if (!point) continue;
            ridersByPoint.set(point, (ridersByPoint.get(point) ?? 0) + 1);
        }

        const plan = aggregateStaffing({ orders, targetWeekday: weekday, ridersByPoint });
        const payload: StaffingPlan = { targetDate: campusDayKey(targetDay), weekday, ...plan };
        Logger.info(
            `relay staffing target=${payload.targetDate} weekday=${weekday} points=${payload.gaps.length} `
            + `maxGap=${payload.totalGap}`,
            'CampusRelayStaffing',
        );
        return payload;
    }
}
