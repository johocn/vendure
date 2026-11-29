// P3-1 骑手动态激励：纯函数单测（归一化 / 高峰窗口 / 预约兑现 / 冲单奖跨档 / 东八区自然日）
import { describe, expect, it } from 'vitest';
import {
    chinaDayRange,
    chinaMinutesOf,
    clockMinutes,
    computeRiderIncentive,
    inPeakWindow,
    normalizeRiderIncentive,
    parseRiderIncentive,
} from './rider-incentive';

// 2026-11-26 12:00（东八区）= 04:00Z
const at = (iso: string) => new Date(iso);

describe('rider-incentive 配置归一化', () => {
    it('null/空字符串/空对象 → 关闭（null）', () => {
        expect(normalizeRiderIncentive(null)).toBeNull();
        expect(normalizeRiderIncentive('')).toBeNull();
        expect(normalizeRiderIncentive({})).toEqual({
            enabled: false,
            peak: { windows: [], bonusPerOrder: 0 },
            reservation: { bonusPerOrder: 0 },
            dailyTiers: [],
        });
    });

    it('接受 JSON 字符串；非法 JSON / 数组 / 脏时段直接拒绝', () => {
        expect(normalizeRiderIncentive('{"enabled":true}')?.enabled).toBe(true);
        expect(() => normalizeRiderIncentive('{oops')).toThrow('合法 JSON');
        expect(() => normalizeRiderIncentive([])).toThrow('必须是对象');
        expect(() => normalizeRiderIncentive({ peak: { windows: [{ start: '9:00', end: '10:00' }] } }))
            .toThrow('HH:mm');
        expect(() => normalizeRiderIncentive({ peak: { windows: [{ start: '09:00', end: '09:00' }] } }))
            .toThrow('不能相同');
    });

    it('金额与单量做整数区间校验；冲单档位按单量升序去重', () => {
        expect(() => normalizeRiderIncentive({ peak: { bonusPerOrder: -1 } })).toThrow('高峰时段奖金额');
        expect(() => normalizeRiderIncentive({ dailyTiers: [{ minOrders: 0, bonus: 100 }] }))
            .toThrow('冲单档位单量');
        const cfg = normalizeRiderIncentive({
            enabled: true,
            dailyTiers: [{ minOrders: 10, bonus: 800 }, { minOrders: 5, bonus: 300 }, { minOrders: 10, bonus: 900 }],
        });
        expect(cfg!.dailyTiers).toEqual([
            { minOrders: 5, bonus: 300 },
            { minOrders: 10, bonus: 900 },
        ]);
    });

    it('运行时宽松解析：脏配置按未配置处理，不抛错', () => {
        expect(parseRiderIncentive({ peak: { windows: 'x' } })).toBeNull();
    });
});

describe('rider-incentive 时间口径', () => {
    it('clockMinutes / inPeakWindow：普通窗口与跨零点窗口', () => {
        expect(clockMinutes('11:30')).toBe(690);
        expect(clockMinutes('24:00')).toBeNull();
        expect(inPeakWindow(690, { start: '11:00', end: '13:00' })).toBe(true);
        expect(inPeakWindow(780, { start: '11:00', end: '13:00' })).toBe(false); // 结束不含
        // 22:00-01:00 跨零点
        expect(inPeakWindow(23 * 60, { start: '22:00', end: '01:00' })).toBe(true);
        expect(inPeakWindow(30, { start: '22:00', end: '01:00' })).toBe(true);
        expect(inPeakWindow(12 * 60, { start: '22:00', end: '01:00' })).toBe(false);
    });

    it('chinaMinutesOf / chinaDayRange：UTC 04:00 → 东八区 12:00，自然日从 16:00Z 起', () => {
        const d = at('2026-11-26T04:00:00.000Z');
        expect(chinaMinutesOf(d)).toBe(12 * 60);
        const { start, end } = chinaDayRange(d);
        expect(start.toISOString()).toBe('2026-11-25T16:00:00.000Z');
        expect(end.toISOString()).toBe('2026-11-26T16:00:00.000Z');
    });
});

describe('rider-incentive 计算', () => {
    const config = normalizeRiderIncentive({
        enabled: true,
        peak: { windows: [{ start: '11:00', end: '13:00' }], bonusPerOrder: 200 },
        reservation: { bonusPerOrder: 100 },
        dailyTiers: [{ minOrders: 5, bonus: 300 }, { minOrders: 10, bonus: 800 }],
    });

    it('未启用 → 0，不产生原因', () => {
        expect(computeRiderIncentive({
            config: normalizeRiderIncentive({ enabled: false, peak: { bonusPerOrder: 200 } }),
            deliveredAt: at('2026-11-26T04:00:00.000Z'),
            completedToday: 0,
            isReservationFulfilled: false,
        })).toEqual({ bonus: 0, note: '' });
    });

    it('高峰 + 预约兑现同时命中，累加并留痕', () => {
        const res = computeRiderIncentive({
            config,
            deliveredAt: at('2026-11-26T04:00:00.000Z'), // 12:00
            completedToday: 0,
            isReservationFulfilled: true,
        });
        expect(res.bonus).toBe(300);
        expect(res.note).toContain('高峰时段奖');
        expect(res.note).toContain('预约兑现奖');
    });

    it('冲单奖只在跨档那一单发一次（completedToday=4 → 第 5 单）', () => {
        const res = computeRiderIncentive({
            config,
            deliveredAt: at('2026-11-25T20:00:00.000Z'), // 次日 04:00，非高峰
            completedToday: 4,
            isReservationFulfilled: false,
        });
        expect(res.bonus).toBe(300);
        expect(res.note).toContain('第 5 单');

        const next = computeRiderIncentive({
            config,
            deliveredAt: at('2026-11-25T20:10:00.000Z'),
            completedToday: 5,
            isReservationFulfilled: false,
        });
        expect(next.bonus).toBe(0); // 第 6 单不重复发 5 单档
    });

    it('已过档位（completedToday=9 → 第 10 单）命中更高档', () => {
        const res = computeRiderIncentive({
            config,
            deliveredAt: at('2026-11-25T20:00:00.000Z'),
            completedToday: 9,
            isReservationFulfilled: false,
        });
        expect(res.bonus).toBe(800);
        expect(res.note).toContain('第 10 单');
    });

    it('高峰窗口外不发达标奖之外的奖励', () => {
        const res = computeRiderIncentive({
            config,
            deliveredAt: at('2026-11-25T21:00:00.000Z'), // 05:00
            completedToday: 0,
            isReservationFulfilled: false,
        });
        expect(res.bonus).toBe(0);
    });
});
