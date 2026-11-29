import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    clearRoutePolylineCache,
    decodeTencentPolyline,
    isPlausiblePolyline,
    tencentRoutePolyline,
} from './tencent-route';

const points = [
    { lat: 30.0, lng: 120.0 },
    { lat: 30.01, lng: 120.01 },
    { lat: 30.02, lng: 120.02 },
];

/** 构造腾讯压缩折线：首两点绝对坐标，之后为相对增量（×1e6） */
function encodePolyline(coords: Array<{ lat: number; lng: number }>): number[] {
    const out: number[] = [coords[0].lat, coords[0].lng];
    for (let i = 1; i < coords.length; i++) {
        out.push(Math.round((coords[i].lat - coords[i - 1].lat) * 1e6));
        out.push(Math.round((coords[i].lng - coords[i - 1].lng) * 1e6));
    }
    return out;
}

function route(polyline: number[]) {
    return { status: 0, result: { routes: [{ polyline }] } };
}

/** 浮点还原有 1e-15 级误差，坐标按 6 位小数比较 */
function expectCoords(actual: Array<{ lat: number; lng: number }>, expected: Array<{ lat: number; lng: number }>) {
    expect(actual).toHaveLength(expected.length);
    actual.forEach((p, i) => {
        expect(p.lat).toBeCloseTo(expected[i].lat, 6);
        expect(p.lng).toBeCloseTo(expected[i].lng, 6);
    });
}

describe('decodeTencentPolyline', () => {
    it('首两点为绝对坐标，后续按增量还原', () => {
        const decoded = decodeTencentPolyline([30, 120, 10000, 10000, 10000, 10000]);
        expectCoords(decoded, [
            { lat: 30, lng: 120 },
            { lat: 30.01, lng: 120.01 },
            { lat: 30.02, lng: 120.02 },
        ]);
    });

    it('非数组/奇数长度/脏数据返回空数组', () => {
        expect(decodeTencentPolyline(null)).toEqual([]);
        expect(decodeTencentPolyline([])).toEqual([]);
        expect(decodeTencentPolyline([30, 120, 'x'])).toEqual([]);
    });
});

describe('isPlausiblePolyline（路线数据校验）', () => {
    const stops = [
        { lat: 30, lng: 120 },
        { lat: 30.01, lng: 120.01 },
    ];

    it('首尾贴停靠点且不越界 → 可信', () => {
        expect(isPlausiblePolyline([
            { lat: 30, lng: 120 },
            { lat: 30.005, lng: 120.006 },
            { lat: 30.01, lng: 120.01 },
        ], stops)).toBe(true);
    });

    it('首尾偏离停靠点超过阈值 → 不可信', () => {
        expect(isPlausiblePolyline([
            { lat: 30, lng: 120 },
            { lat: 30.01, lng: 120.01 },
            { lat: 31, lng: 121 },
        ], stops)).toBe(false);
    });

    it('中间点越出包围盒 → 不可信', () => {
        expect(isPlausiblePolyline([
            { lat: 30, lng: 120 },
            { lat: 30.5, lng: 120 },
            { lat: 30.01, lng: 120.01 },
        ], stops)).toBe(false);
    });

    it('点数不足 / 停靠点不足 → 不可信', () => {
        expect(isPlausiblePolyline([{ lat: 30, lng: 120 }], stops)).toBe(false);
        expect(isPlausiblePolyline(stops, [stops[0]])).toBe(false);
    });
});

describe('tencentRoutePolyline', () => {
    beforeEach(() => clearRoutePolylineCache());
    afterEach(() => vi.unstubAllGlobals());

    it('按相邻停靠点逐段请求并拼接（去重段间重合点）', async () => {
        const fetchMock = vi.fn(async (url: string) => ({
            ok: true,
            json: async () => (String(url).includes('to=30.01,120.01')
                ? route(encodePolyline([
                    { lat: 30.0, lng: 120.0 },
                    { lat: 30.005, lng: 120.005 },
                    { lat: 30.01, lng: 120.01 },
                ]))
                : route(encodePolyline([
                    { lat: 30.01, lng: 120.01 },
                    { lat: 30.02, lng: 120.02 },
                ]))),
        }));
        vi.stubGlobal('fetch', fetchMock);

        const merged = await tencentRoutePolyline(points);
        expect(fetchMock).toHaveBeenCalledTimes(2);
        const firstUrl = String((fetchMock.mock.calls[0] as any[])[0]);
        expect(firstUrl).toContain('/bicycling/');
        expect(firstUrl).toContain('from=30,120');
        expect(firstUrl).toContain('to=30.01,120.01');
        // 服务端请求需带白名单域名 Referer，否则腾讯返回 110
        expect((fetchMock.mock.calls[0] as any[])[1]?.headers?.Referer).toContain('lindabang.cn');
        expectCoords(merged ?? [], [
            { lat: 30, lng: 120 },
            { lat: 30.005, lng: 120.005 },
            { lat: 30.01, lng: 120.01 },
            { lat: 30.02, lng: 120.02 },
        ]);
    });

    it('status 非 0 返回 null，由调用方回退直线', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ status: 311, message: 'key error' }) })));
        expect(await tencentRoutePolyline(points)).toBeNull();
    });

    it('失败后冷却期内不再重复请求（避免继续消耗配额）', async () => {
        const fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({ status: 121, message: 'quota' }) }));
        vi.stubGlobal('fetch', fetchMock);
        expect(await tencentRoutePolyline(points)).toBeNull();
        expect(await tencentRoutePolyline(points)).toBeNull();
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('接口返回错误城市的路线（越界）→ 判为异常并回退', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => ({
            ok: true,
            json: async () => route(encodePolyline([
                { lat: 40, lng: 121 },
                { lat: 40.01, lng: 121.01 },
            ])),
        })));
        expect(await tencentRoutePolyline(points)).toBeNull();
    });

    it('某一段无路线 → 整体返回 null', async () => {
        let call = 0;
        vi.stubGlobal('fetch', vi.fn(async () => {
            call += 1;
            // 第一段正常，第二段空路线
            return {
                ok: true,
                json: async () => (call === 1
                    ? route(encodePolyline([{ lat: 30, lng: 120 }, { lat: 30.01, lng: 120.01 }]))
                    : { status: 0, result: { routes: [] } }),
            };
        }));
        expect(await tencentRoutePolyline(points)).toBeNull();
    });

    it('请求异常返回 null，不抛出', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => {
            throw new Error('network down');
        }));
        await expect(tencentRoutePolyline(points)).resolves.toBeNull();
    });

    it('少于两个点直接返回 null，不发请求', async () => {
        const fetchMock = vi.fn();
        vi.stubGlobal('fetch', fetchMock);
        expect(await tencentRoutePolyline([points[0]])).toBeNull();
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('相同坐标集合命中缓存，不重复请求', async () => {
        const fetchMock = vi.fn(async () => ({
            ok: true,
            json: async () => route(encodePolyline([{ lat: 30, lng: 120 }, { lat: 30.01, lng: 120.01 }])),
        }));
        vi.stubGlobal('fetch', fetchMock);
        await tencentRoutePolyline([points[0], points[1]]);
        expect(fetchMock).toHaveBeenCalledTimes(1);
        await tencentRoutePolyline([points[0], points[1]]);
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });
});
