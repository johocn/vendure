import { describe, expect, it } from 'vitest';
import { aggregateStaffing, campusWeekday, resolveTargetDay } from './relay-staffing.service';

const at = (iso: string) => new Date(iso);

describe('relay-staffing（驻点排班预测）', () => {
    it('目标日期缺省=明天，非法日期回退明天（校园时区）', () => {
        const now = at('2026-11-26T10:00:00+08:00').getTime();
        const tomorrow = resolveTargetDay(null, now);
        expect(tomorrow).toBe(at('2026-11-27T00:00:00+08:00').getTime());
        expect(resolveTargetDay('bad', now)).toBe(tomorrow);
        expect(resolveTargetDay('2026-12-01', now)).toBe(at('2026-12-01T00:00:00+08:00').getTime());
    });

    it('campusWeekday 按 UTC+8 计算（2026-11-26 为周四=4）', () => {
        expect(campusWeekday(at('2026-11-26T00:30:00+08:00').getTime())).toBe(4);
    });

    it('同星期几同小时取日均单量并折算建议人数与缺口', () => {
        // 目标周五（5）；4 周内周五 11 点各 2 单 → 日均 2 单；13 点 4 单 → 日均 4 单
        const rows = [
            '2026-11-06', '2026-11-13', '2026-11-20', '2026-11-27',
        ].flatMap(d => [
            { customFields: { handoverPointName: 'A点', handoverAt: at(`${d}T11:10:00+08:00`) } },
            { customFields: { handoverPointName: 'A点', handoverAt: at(`${d}T11:40:00+08:00`) } },
            { customFields: { handoverPointName: 'A点', handoverAt: at(`${d}T13:05:00+08:00`) } },
            { customFields: { handoverPointName: 'A点', handoverAt: at(`${d}T13:25:00+08:00`) } },
            { customFields: { handoverPointName: 'A点', handoverAt: at(`${d}T13:45:00+08:00`) } },
            { customFields: { handoverPointName: 'A点', handoverAt: at(`${d}T13:55:00+08:00`) } },
        ]);
        const plan = aggregateStaffing({
            orders: rows,
            targetWeekday: 5,
            ridersByPoint: new Map([['A点', 1]]),
            capacityPerRiderHour: 3,
        });
        const h11 = plan.rows.find(r => r.hour === 11);
        const h13 = plan.rows.find(r => r.hour === 13);
        expect(h11).toMatchObject({ avgOrders: 2, suggestedRiders: 1, taggedRiders: 1, gap: 0 });
        expect(h13).toMatchObject({ avgOrders: 4, suggestedRiders: 2, taggedRiders: 1, gap: 1 });
        expect(plan.gaps[0]).toMatchObject({ handoverPoint: 'A点', peakHour: 13, maxGap: 1 });
        expect(plan.totalGap).toBe(1);
    });

    it('只统计目标星期几；无交接时间/未匹配的点忽略', () => {
        const plan = aggregateStaffing({
            orders: [
                { customFields: { handoverPointName: 'A点', handoverAt: at('2026-11-24T11:10:00+08:00') } }, // 周二
                { customFields: { handoverPointName: 'A点', handoverAt: null } },
                { customFields: { handoverPointName: 'A点' } },
            ],
            targetWeekday: 5,
            ridersByPoint: new Map(),
        });
        expect(plan.rows).toEqual([]);
        expect(plan.totalGap).toBe(0);
    });

    it('未配置驻点骑手时缺口=建议人数', () => {
        const plan = aggregateStaffing({
            orders: [{ customFields: { handoverPointName: 'B点', handoverAt: at('2026-11-27T12:05:00+08:00') } }],
            targetWeekday: 5,
            weeks: 4,
            ridersByPoint: new Map(),
            capacityPerRiderHour: 3,
        });
        const row = plan.rows[0];
        expect(row.avgOrders).toBe(0.3); // 1/4 四舍五入
        expect(row.suggestedRiders).toBe(1); // ceil(0.3/3)=1
        expect(row.gap).toBe(1);
    });
});
