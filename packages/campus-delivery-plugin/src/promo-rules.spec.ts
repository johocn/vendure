import { describe, expect, it } from 'vitest';
import { MAX_PROMO_RULES, normalizePromoRules, parsePromoRulesLoose } from './promo-rules';

describe('promo-rules', () => {
    it('normalize：按门槛升序归一，null/空数组返回 null', () => {
        expect(normalizePromoRules(null)).toBeNull();
        expect(normalizePromoRules([])).toBeNull();
        expect(normalizePromoRules([
            { thresholdFen: 3000, discountFen: 800 },
            { thresholdFen: 2000, discountFen: 400 },
        ])).toEqual([
            { thresholdFen: 2000, discountFen: 400 },
            { thresholdFen: 3000, discountFen: 800 },
        ]);
    });

    it('normalize：非法档位/重复门槛/减额不小于门槛/超上限直接抛错', () => {
        expect(() => normalizePromoRules('x')).toThrow();
        expect(() => normalizePromoRules([{ thresholdFen: 0, discountFen: 100 }])).toThrow();
        expect(() => normalizePromoRules([{ thresholdFen: 1000, discountFen: 0 }])).toThrow();
        expect(() => normalizePromoRules([{ thresholdFen: 1000, discountFen: 1000 }])).toThrow();
        expect(() => normalizePromoRules([{ thresholdFen: 1000, discountFen: 1200 }])).toThrow();
        expect(() => normalizePromoRules([
            { thresholdFen: 1000, discountFen: 100 },
            { thresholdFen: 1000, discountFen: 200 },
        ])).toThrow();
        expect(() => normalizePromoRules(
            Array.from({ length: MAX_PROMO_RULES + 1 }, (_, i) => ({ thresholdFen: (i + 1) * 100, discountFen: 10 })),
        )).toThrow();
    });

    it('parseLoose：脏项丢弃、门槛去重、永不抛错', () => {
        expect(parsePromoRulesLoose(undefined)).toEqual([]);
        expect(parsePromoRulesLoose('bad')).toEqual([]);
        expect(parsePromoRulesLoose([
            { thresholdFen: 3000, discountFen: 800 },
            { thresholdFen: 3000, discountFen: 900 },
            { thresholdFen: 0, discountFen: 100 },
            { thresholdFen: 1000, discountFen: 1000 },
            { thresholdFen: 2000, discountFen: 400 },
        ])).toEqual([
            { thresholdFen: 2000, discountFen: 400 },
            { thresholdFen: 3000, discountFen: 800 },
        ]);
    });
});
