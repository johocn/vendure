import { describe, expect, it } from 'vitest';
import { estimateTravelMinutes } from './delivery-eta';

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
