import { describe, expect, it } from 'vitest';
import { NEUTRAL_ON_TIME_RATE, pickRiderForOrder, scoreRider } from './dispatch-scoring';

const base = { id: 1, credit: 100, load: 0 };

describe('dispatch-scoring（调度 2.0 加权评分）', () => {
    it('同等条件信用分高者优先', () => {
        const best = pickRiderForOrder(
            [{ ...base, id: 7 }, { ...base, id: 8, credit: 90 }],
            {},
        );
        expect(best?.id).toBe(7);
    });

    it('负载每 +1 单显著扣分：高信用但有 1 单在途时让位空闲骑手', () => {
        const best = pickRiderForOrder(
            [{ ...base, id: 7, load: 1 }, { ...base, id: 8, credit: 90 }],
            {},
        );
        expect(best?.id).toBe(8);
    });

    it('准点率高于中性值时加分，低于时扣分', () => {
        const good = scoreRider({ ...base, onTimeRate: 100 }, {});
        const neutral = scoreRider({ ...base, onTimeRate: NEUTRAL_ON_TIME_RATE }, {});
        const bad = scoreRider({ ...base, onTimeRate: 60 }, {});
        expect(good).toBeGreaterThan(neutral);
        expect(bad).toBeLessThan(neutral);
    });

    it('楼栋熟练度最多计 20 单，避免单点骑手被垄断', () => {
        const expert = scoreRider({ ...base, familiarOrders: 50 }, {});
        const capped = scoreRider({ ...base, familiarOrders: 20 }, {});
        expect(expert).toBe(capped);
        expect(expert).toBeGreaterThan(scoreRider({ ...base, familiarOrders: 0 }, {}));
    });

    it('驻点标签与交接点一致时加分；不一致不加', () => {
        const match = scoreRider({ ...base, stationPoint: 'A点' }, { handoverPointName: 'A点' });
        const mismatch = scoreRider({ ...base, stationPoint: 'B点' }, { handoverPointName: 'A点' });
        expect(match - mismatch).toBe(5);
    });

    it('取货点更近的骑手优先（顺路度）', () => {
        const order = { pickup: { lat: 30.0, lng: 120.0 } };
        const near = scoreRider({ ...base, id: 7, lat: 30.001, lng: 120.0 }, order);
        const far = scoreRider({ ...base, id: 8, lat: 30.03, lng: 120.0 }, order);
        expect(near).toBeGreaterThan(far);
    });

    it('无位置/无取货点时不扣顺路分（中性回退）', () => {
        expect(scoreRider(base, {})).toBe(scoreRider({ ...base, lat: null, lng: null }, {}));
    });

    it('空候选返回 null', () => {
        expect(pickRiderForOrder([], {})).toBeNull();
    });
});
