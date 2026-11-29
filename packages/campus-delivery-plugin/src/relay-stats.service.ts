import { Injectable } from '@nestjs/common';
import { Logger, Order, Permission, RequestContext, TransactionalConnection } from '@vendure/core';
import { CampusFulfillmentConfig } from './campus-fulfillment-config.entity';
import { campusHour } from './campus-time';
import { normalizeRange, StatsRange, windowStartOf } from './delivery-stats.service';

const DEFAULT_GRACE_MIN = 10;
const DEFAULT_CHANNEL_CODE = '__default_channel__';
const UNKNOWN_POINT = '未分配交接点';

/** 迟到归因（P2-2）：与订单 leg1LateReason 落库值一致；none=准点或未归因 */
export type RelayLateKey = 'leg1_late' | 'handover_wait' | 'leg2_late' | 'none';

export interface RelayOrderLike {
    id: unknown;
    code: string;
    state?: string;
    createdAt: Date | string;
    channels?: Array<{ id: unknown; code: string }> | null;
    customFields: {
        fulfillmentRoute?: string | null;
        handoverAt?: Date | string | null;
        leg1DueAt?: Date | string | null;
        leg2DueAt?: Date | string | null;
        pickedUpAt?: Date | string | null;
        deliveredAt?: Date | string | null;
        handoverWaitSec?: number | null;
        relayReservedAt?: Date | string | null;
        relayAcceptedAt?: Date | string | null;
        leg1LateReason?: string | null;
        exceptionType?: string | null;
        riderEarning?: number | null;
        handoverPointName?: string | null;
    };
}

export interface RelayStatsKpi {
    relayOrders: number;
    /** 第一段到交接点准时率（handoverAt ≤ leg1DueAt） */
    leg1OnTimeRate: number;
    /** 交接等待（货到→第二段取货）中位数/95 分位，单位分钟 */
    handoverWaitP50: number;
    handoverWaitP95: number;
    /** 第二段送达准时率（deliveredAt ≤ leg2DueAt + 渠道宽限） */
    leg2OnTimeRate: number;
    /** 预约覆盖率：有 relayReservedAt 的接力单占比 */
    reserveCoverage: number;
    /** 预约兑现率：预约骑手实际接手（relayAcceptedAt）占比 */
    reserveFulfillRate: number;
    /** 交接异常率：handover_lost/handover_wrong 占比 */
    lostRate: number;
    /** 单均接力成本（分）：第二段骑手分成均值 */
    avgRelayCostFen: number;
}

export interface RelayLateBreakdown {
    leg1Late: number;
    handoverWait: number;
    leg2Late: number;
    none: number;
}

export interface RelayPointLine {
    handoverPoint: string;
    orders: number;
    leg1OnTimeRate: number;
    handoverWaitP50: number;
    handoverWaitP95: number;
    leg2OnTimeRate: number;
    lostRate: number;
}

export interface RelayHourLine {
    /** 校园小时 0-23（窗口内聚合，用于时段下钻） */
    hour: number;
    orders: number;
    handoverWaitP50: number;
}

export interface RelayStatsPayload {
    range: StatsRange;
    windowStart: Date;
    kpis: RelayStatsKpi;
    lateBreakdown: RelayLateBreakdown;
    byPoint: RelayPointLine[];
    byHour: RelayHourLine[];
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const minOf = (sec: number) => round1(sec / 60);
const rateOf = (hit: number, scored: number) => (scored > 0 ? round1((hit / scored) * 100) : 0);

function msOf(v: Date | string | null | undefined): number {
    if (v == null || String(v).trim() === '') return NaN;
    const d = v instanceof Date ? v : new Date(v);
    return d.getTime();
}

/** 最近秩百分位（P50/P95）：样本为空返回 0，单位毫秒 */
export function percentile(values: number[], p: number): number {
    if (!values.length) return 0;
    const sorted = [...values].sort((a, b) => a - b);
    const rank = Math.ceil((p / 100) * sorted.length) - 1;
    return sorted[Math.min(sorted.length - 1, Math.max(0, rank))];
}

/** 交接等待秒数：优先用落库值（取货时写入），历史单回退 pickedUpAt - handoverAt */
export function handoverWaitSecOf(cf: RelayOrderLike['customFields']): number | null {
    const stored = Number(cf?.handoverWaitSec ?? NaN);
    if (Number.isFinite(stored) && stored >= 0) return stored;
    const arrived = msOf(cf?.handoverAt);
    const picked = msOf(cf?.pickedUpAt);
    if (!Number.isFinite(arrived) || !Number.isFinite(picked)) return null;
    return Math.max(0, Math.round((picked - arrived) / 1000));
}

/** 交接类异常（P1-6 新增类型） */
export function isHandoverLost(cf: RelayOrderLike['customFields']): boolean {
    const type = String(cf?.exceptionType ?? '');
    return type === 'handover_lost' || type === 'handover_wrong';
}

function lateKeyOf(cf: RelayOrderLike['customFields']): RelayLateKey {
    const reason = String(cf?.leg1LateReason ?? '');
    if (reason === 'leg1_late' || reason === 'handover_wait' || reason === 'leg2_late') return reason;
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
export function aggregateRelayStats(args: {
    orders: RelayOrderLike[];
    graceByChannel: Map<number, number>;
    windowStart: number;
    now: number;
    range: StatsRange;
}): RelayStatsPayload {
    const { orders: rawOrders, graceByChannel, windowStart, range } = args;
    const orders = rawOrders.filter(o => o.state !== 'Cancelled');

    interface Bucket {
        orders: number;
        leg1Scored: number;
        leg1OnTime: number;
        leg2Scored: number;
        leg2OnTime: number;
        lost: number;
        waits: number[];
    }
    const emptyBucket = (): Bucket => ({
        orders: 0, leg1Scored: 0, leg1OnTime: 0, leg2Scored: 0, leg2OnTime: 0, lost: 0, waits: [],
    });
    const byPoint = new Map<string, Bucket>();
    const byHour = new Map<number, Bucket>();
    const bucketOf = (map: Map<any, Bucket>, key: any) => {
        let b = map.get(key);
        if (!b) { b = emptyBucket(); map.set(key, b); }
        return b;
    };

    let leg1Scored = 0, leg1OnTime = 0, leg2Scored = 0, leg2OnTime = 0;
    let reserved = 0, fulfilled = 0, lost = 0, costSum = 0, costN = 0;
    const waitsAll: number[] = [];
    const lateBreakdown: RelayLateBreakdown = { leg1Late: 0, handoverWait: 0, leg2Late: 0, none: 0 };

    for (const o of orders) {
        const cf = (o.customFields ?? {}) as RelayOrderLike['customFields'];
        const ch = (o.channels ?? []).find(c => c.code !== DEFAULT_CHANNEL_CODE) ?? (o.channels ?? [])[0];
        const chId = ch ? Number(ch.id) : 0;
        const graceMs = (graceByChannel.get(chId) ?? DEFAULT_GRACE_MIN) * 60_000;
        const point = String(cf.handoverPointName ?? '').trim() || UNKNOWN_POINT;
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
            if (cf.relayAcceptedAt != null && String(cf.relayAcceptedAt).trim() !== '') fulfilled++;
        }

        // 丢失/错拿
        if (isHandoverLost(cf)) {
            lost++;
            pb.lost++;
        }

        // 单均成本（仅送达单有分成）
        const earning = Number(cf.riderEarning ?? NaN);
        if (Number.isFinite(earning) && Number.isFinite(deliveredAt)) {
            costSum += earning;
            costN++;
        }

        // 迟到归因（只统计送达单，未送达还在途不归因）
        if (Number.isFinite(deliveredAt)) {
            const key = lateKeyOf(cf);
            if (key === 'leg1_late') lateBreakdown.leg1Late++;
            else if (key === 'handover_wait') lateBreakdown.handoverWait++;
            else if (key === 'leg2_late') lateBreakdown.leg2Late++;
            else lateBreakdown.none++;
        }

        // 时段下钻：按入厅时间（缺失回退 createdAt）归到校园小时
        const hourAnchor = msOf(cf.handoverAt);
        const at = Number.isFinite(hourAnchor) ? hourAnchor : msOf(o.createdAt);
        if (Number.isFinite(at)) bucketOf(byHour, campusHour(at)).orders++;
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

@Injectable()
export class RelayStatsService {
    constructor(private connection: TransactionalConnection) {}

    async stats(ctx: RequestContext, rangeInput?: string | null): Promise<RelayStatsPayload> {
        const range = normalizeRange(rangeInput);
        const now = Date.now();
        const windowStart = windowStartOf(range, now);
        // 租户隔离与配送看板一致：非平台超管只看本渠道
        const qb = this.connection
            .getRepository(ctx, Order)
            .createQueryBuilder('order')
            .leftJoinAndSelect('order.channels', 'channel')
            .where('order.createdAt >= :ws', { ws: new Date(windowStart) })
            .andWhere('order.state != :st', { st: 'Cancelled' })
            .andWhere('order.customFields.hallStatus IS NOT NULL')
            .andWhere('order.customFields.fulfillmentRoute IN (:...routes)', { routes: ['R1', 'R2'] });
        if (!ctx.userHasPermissions([Permission.SuperAdmin])) {
            qb.andWhere('channel.id = :ch', { ch: ctx.channelId as any });
        }
        const orders = (await qb.getMany()) as unknown as RelayOrderLike[];
        const configs = await this.connection.getRepository(ctx, CampusFulfillmentConfig).find();
        const graceByChannel = new Map(configs.map(c => [Number(c.channelId), c.timeoutGraceMinutes]));
        const payload = aggregateRelayStats({ orders, graceByChannel, windowStart, now, range });
        Logger.info(
            `relay stats range=${range} orders=${payload.kpis.relayOrders} `
            + `waitP50=${payload.kpis.handoverWaitP50}min leg2OnTime=${payload.kpis.leg2OnTimeRate}%`,
            'CampusRelayStats',
        );
        return payload;
    }
}
