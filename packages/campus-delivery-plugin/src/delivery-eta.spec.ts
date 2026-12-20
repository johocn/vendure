import { describe, expect, it } from 'vitest';
import { estimateTravelMinutes, prepRemainingMinutes } from './delivery-eta';

describe('estimateTravelMinutes（P0 ETA）', () => {
    it('无效/零距离返回 0', () => {
        expect(estimateTravelMinutes(0)).toBe(0);
        expect(estimateTravelMinutes(-10)).toBe(0);
        expect(estimateTravelMinutes(Number.NaN)).toBe(0);
    });

    it('30m 内视为已到楼下', () => {
        expect(estimateTravelMinutes(29)).toBe(0);
    });

    it('按道路绕行系数折算并加楼栋缓冲', () => {
        // 100m × 1.3 = 130m → 0.52min → 1 + 2
        expect(estimateTravelMinutes(100)).toBe(3);
        // 1000m × 1.3 / 4.2 ≈ 5.16min → 6 + 2
        expect(estimateTravelMinutes(1000)).toBe(8);
    });

    it('接力到交接点可关闭上楼缓冲', () => {
        expect(estimateTravelMinutes(1000, { entryBufferMin: 0 })).toBe(6);
    });

    it('支持自定义速度与绕行系数', () => {
        expect(estimateTravelMinutes(1000, { speedMps: 2.1 })).toBe(13);
        expect(estimateTravelMinutes(1000, { detourFactor: 1 })).toBe(6);
    });

    it('速度非法时降级为 0，避免除零', () => {
        expect(estimateTravelMinutes(1000, { speedMps: 0 })).toBe(0);
    });
});

describe('prepRemainingMinutes（商家出餐时间）', () => {
    const now = new Date('2026-12-09T12:00:00+08:00').getTime();

    it('无接单时间时返回完整出餐时长', () => {
        expect(prepRemainingMinutes(null, 15, now)).toBe(15);
    });

    it('按接单至今已过时间扣减并向上取整', () => {
        expect(prepRemainingMinutes('2026-12-09T11:55:00+08:00', 15, now)).toBe(10);
        expect(prepRemainingMinutes('2026-12-09T11:54:30+08:00', 15, now)).toBe(10);
    });

    it('超过平均出餐时长后为 0', () => {
        expect(prepRemainingMinutes('2026-12-09T11:30:00+08:00', 15, now)).toBe(0);
    });

    it('非法出餐时长返回 0', () => {
        expect(prepRemainingMinutes(new Date(now), 0, now)).toBe(0);
        expect(prepRemainingMinutes(new Date(now), Number.NaN, now)).toBe(0);
    });
});
