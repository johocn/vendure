import { describe, expect, it } from 'vitest';
import { aggregateRelayStats, handoverWaitSecOf, percentile, RelayOrderLike } from './relay-stats.service';

const at = (hhmm: string) => new Date(`2026-11-26T${hhmm}:00+08:00`);

function order(id: number, cf: RelayOrderLike['customFields'], channels?: any[]): RelayOrderLike {
    return {
        id,
        code: `O${id}`,
        state: 'PaymentSettled',
        createdAt: at('09:00'),
        channels: channels ?? [{ id: 1, code: 'default' }],
        customFields: cf,
    };
}

describe('relay-stats（R1 接力看板聚合）', () => {
    it('percentile 使用最近秩，空样本返回 0', () => {
        expect(percentile([], 50)).toBe(0);
        expect(percentile([120, 180, 1800], 50)).toBe(180);
        expect(percentile([120, 180, 1800], 95)).toBe(1800);
    });

    it('交接等待秒数：优先落库值，缺失回退 handoverAt→pickedUpAt', () => {
        expect(handoverWaitSecOf({ handoverWaitSec: 90 })).toBe(90);
        expect(handoverWaitSecOf({ handoverAt: at('10:00'), pickedUpAt: at('10:05') })).toBe(300);
        expect(handoverWaitSecOf({})).toBeNull();
    });

    it('分段准时/等待分位/预约兑现/丢餐率/单均成本按口径聚合', () => {
        const orders: RelayOrderLike[] = [
            // A：第一段准点、交接 3min、第二段准点、预约并兑现
            order(1, {
                fulfillmentRoute: 'R1',
                handoverPointName: 'A点',
                handoverAt: at('10:00'),
                leg1DueAt: at('10:05'),
                pickedUpAt: at('10:03'),
                relayReservedAt: at('09:50'),
                relayAcceptedAt: at('10:00'),
                deliveredAt: at('10:20'),
                leg2DueAt: at('10:15'),
                riderEarning: 500,
            }),
            // B：第一段迟到、等待 30min、第二段迟到、交接丢餐
            order(2, {
                fulfillmentRoute: 'R2',
                handoverPointName: 'B点',
                handoverAt: at('10:00'),
                leg1DueAt: at('09:55'),
                pickedUpAt: at('10:30'),
                deliveredAt: at('11:00'),
                leg2DueAt: at('10:30'),
                leg1LateReason: 'leg1_late',
                exceptionType: 'handover_lost',
                riderEarning: 300,
            }),
            // D：无截止的历史单不计分；已送达但无分成
            order(3, {
                fulfillmentRoute: 'R1',
                handoverPointName: 'A点',
                handoverWaitSec: 120,
                deliveredAt: at('09:40'),
            }),
        ];
        const payload = aggregateRelayStats({
            orders,
            graceByChannel: new Map([[1, 10]]),
            windowStart: at('00:00').getTime(),
            now: at('12:00').getTime(),
            range: '7d',
        });

        expect(payload.kpis.relayOrders).toBe(3);
        expect(payload.kpis.leg1OnTimeRate).toBe(50); // 1/2
        expect(payload.kpis.handoverWaitP50).toBe(3); // 180s
        expect(payload.kpis.handoverWaitP95).toBe(30); // 1800s
        expect(payload.kpis.leg2OnTimeRate).toBe(50); // A 准点（+10min 宽限），B 迟到
        expect(payload.kpis.reserveCoverage).toBeCloseTo(33.3, 1);
        expect(payload.kpis.reserveFulfillRate).toBe(100);
        expect(payload.kpis.lostRate).toBeCloseTo(33.3, 1);
        expect(payload.kpis.avgRelayCostFen).toBe(400); // (500+300)/2
        expect(payload.lateBreakdown).toEqual({ leg1Late: 1, handoverWait: 0, leg2Late: 0, none: 2 });
        expect(payload.byPoint[0]).toMatchObject({ handoverPoint: 'A点', orders: 2, leg1OnTimeRate: 100 });
        expect(payload.byPoint[1]).toMatchObject({ handoverPoint: 'B点', orders: 1, leg2OnTimeRate: 0, lostRate: 100 });
        expect(payload.byHour.map(h => h.hour)).toEqual([9, 10]);
    });

    it('取消单不计入任何口径', () => {
        const payload = aggregateRelayStats({
            orders: [{ ...order(9, { fulfillmentRoute: 'R1' }), state: 'Cancelled' }],
            graceByChannel: new Map(),
            windowStart: 0,
            now: Date.now(),
            range: 'today',
        });
        expect(payload.kpis.relayOrders).toBe(0);
        expect(payload.kpis.leg1OnTimeRate).toBe(0);
    });
});
