import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearDistanceMatrixCache, tencentDistanceMatrix } from './tencent-distance-matrix';

const points = [
    { lat: 30.0, lng: 120.0 },
    { lat: 30.01, lng: 120.01 },
];

function mockFetch(json: any, ok = true) {
    const fn = vi.fn(async () => ({ ok, json: async () => json }));
    vi.stubGlobal('fetch', fn);
    return fn;
}

describe('tencentDistanceMatrix', () => {
    beforeEach(() => clearDistanceMatrixCache());
    afterEach(() => vi.unstubAllGlobals());

    it('解析腾讯骑行矩阵，覆盖对应有向格', async () => {
        const fetchMock = mockFetch({
            status: 0,
            result: {
                rows: [
                    { elements: [{ from: 0, to: 0, distance: 0 }, { from: 0, to: 1, distance: 1234 }] },
                    { elements: [{ from: 1, to: 0, distance: 1200 }, { from: 1, to: 1, distance: 0 }] },
                ],
            },
        });
        const matrix = await tencentDistanceMatrix(points);
        expect(matrix?.[0][1]).toBe(1234);
        expect(matrix?.[1][0]).toBe(1200);
        // 对角线保持 0
        expect(matrix?.[0][0]).toBe(0);
        const url = String((fetchMock.mock.calls[0] as any[])[0]);
        expect(url).toContain('mode=bicycling');
        expect(url).toContain('from=30,120;30.01,120.01');
    });

    it('元素缺 to 字段时按目标列表顺序对应（腾讯实际返回）', async () => {
        mockFetch({
            status: 0,
            result: {
                rows: [
                    { elements: [{ distance: 0 }, { distance: 2155 }] },
                    { elements: [{ distance: 1915 }, { distance: 0 }] },
                ],
            },
        });
        const matrix = await tencentDistanceMatrix(points);
        expect(matrix?.[0][1]).toBe(2155);
        expect(matrix?.[1][0]).toBe(1915);
    });

    it('status 非 0 返回 null，由调用方回退直线距离', async () => {
        mockFetch({ status: 1, message: 'key error' });
        expect(await tencentDistanceMatrix(points)).toBeNull();
    });

    it('失败后冷却期内不再重复请求（避免继续消耗配额）', async () => {
        const fetchMock = mockFetch({ status: 121, message: 'quota' });
        expect(await tencentDistanceMatrix(points)).toBeNull();
        expect(await tencentDistanceMatrix(points)).toBeNull();
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('请求异常返回 null，不抛出', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => {
            throw new Error('network down');
        }));
        await expect(tencentDistanceMatrix(points)).resolves.toBeNull();
    });

    it('不可达坐标对（distance<=0）保留直线兜底', async () => {
        mockFetch({
            status: 0,
            result: {
                rows: [
                    { elements: [{ from: 0, to: 1, distance: -1 }] },
                    { elements: [{ from: 1, to: 0, distance: 1300 }] },
                ],
            },
        });
        const matrix = await tencentDistanceMatrix(points);
        expect(matrix?.[0][1]).toBeGreaterThan(0);
        expect(matrix?.[1][0]).toBe(1300);
    });

    it('少于两个点直接返回 null，不发请求', async () => {
        const fetchMock = mockFetch({ status: 0, result: { rows: [] } });
        expect(await tencentDistanceMatrix([points[0]])).toBeNull();
        expect(fetchMock).not.toHaveBeenCalled();
    });
});
