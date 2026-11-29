import { describe, expect, it } from 'vitest';
import {
    handoverSlotLabel,
    handoverSlotLabels,
    normalizeHandoverSlots,
    pickFreeHandoverSlot,
} from './handover-slot';

describe('交接格口纯函数（P1）', () => {
    it('normalizeHandoverSlots：前缀去空格转大写，null 视为不启用', () => {
        expect(normalizeHandoverSlots(null)).toEqual([]);
        expect(normalizeHandoverSlots(undefined)).toEqual([]);
        expect(normalizeHandoverSlots([{ prefix: ' a ', count: 3 }])).toEqual([{ prefix: 'A', count: 3 }]);
    });

    it('normalizeHandoverSlots：非法结构/空前缀/超长/重复/数量越界都拒绝', () => {
        expect(() => normalizeHandoverSlots('A' as any)).toThrow('必须是数组');
        expect(() => normalizeHandoverSlots([null])).toThrow('必须是');
        expect(() => normalizeHandoverSlots([{ prefix: '  ', count: 1 }])).toThrow('前缀不能为空');
        expect(() => normalizeHandoverSlots([{ prefix: 'ABCDEFG', count: 1 }])).toThrow('不能超过');
        expect(() => normalizeHandoverSlots([{ prefix: 'A', count: 1 }, { prefix: 'a', count: 2 }]))
            .toThrow('重复');
        expect(() => normalizeHandoverSlots([{ prefix: 'A', count: 0 }])).toThrow('1-99');
        expect(() => normalizeHandoverSlots([{ prefix: 'A', count: 1.5 }])).toThrow('1-99');
        expect(() => normalizeHandoverSlots([{ prefix: 'A', count: 100 }])).toThrow('1-99');
    });

    it('格口号按两位序号展开', () => {
        expect(handoverSlotLabel({ prefix: 'A', count: 3 }, 1)).toBe('A-01');
        expect(handoverSlotLabels([{ prefix: 'A', count: 2 }, { prefix: 'B', count: 1 }]))
            .toEqual(['A-01', 'A-02', 'B-01']);
    });

    it('pickFreeHandoverSlot：跳过已占用，全部占满返回 null', () => {
        const rules = [{ prefix: 'A', count: 3 }];
        expect(pickFreeHandoverSlot(rules, [])).toBe('A-01');
        expect(pickFreeHandoverSlot(rules, ['A-01'])).toBe('A-02');
        // 大小写/空格兼容历史数据
        expect(pickFreeHandoverSlot(rules, [' a-02 '])).toBe('A-01');
        expect(pickFreeHandoverSlot(rules, ['A-01', 'A-02', 'A-03'])).toBeNull();
        expect(pickFreeHandoverSlot([], ['A-01'])).toBeNull();
    });
});
