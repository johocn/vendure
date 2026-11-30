"use strict";
/**
 * 腾讯地图路线折线（骑行）：把多站路线变成一条完整可绘制的路径。
 *
 * 腾讯 WebService 路线规划只有「驾车」文档明确支持 waypoints（最多 30 个），
 * 骑行（bicycling）没有多途经点能力，因此这里按相邻停靠点逐段请求并拼接折线。
 *
 * 设计约定：
 *  - 没有 Key、网络失败、超时、status 非 0、某一段无路线 → 一律返回 null，
 *    由调用方回退停靠点直线连线，绝不阻断导航；
 *  - 结果按坐标集合做 3 分钟内存缓存，骑手反复打开全程路线不会重复打地图接口。
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.decodeTencentPolyline = decodeTencentPolyline;
exports.isPlausiblePolyline = isPlausiblePolyline;
exports.tencentRoutePolyline = tencentRoutePolyline;
exports.clearRoutePolylineCache = clearRoutePolylineCache;
const ENDPOINT = 'https://apis.map.qq.com/ws/direction/v1/bicycling';
const TIMEOUT_MS = 3000;
const CACHE_TTL_MS = 3 * 60000;
const CACHE_MAX_ENTRIES = 100;
/** 失败冷却：额度耗尽/网络异常后短时间内不再重试，避免反复消耗配额 */
const FAIL_COOLDOWN_MS = 60000;
/** 折线首尾与首末停靠点的最大允许偏差（米）：偏离说明返回了错误路线 */
const MAX_ENDPOINT_DRIFT_M = 5000;
/** 折线点允许超出停靠点包围盒的余量（度，约 5.5km） */
const BBOX_PAD_DEG = 0.05;
/** 腾讯地图 WebService Key：优先环境变量；缺省复用 H5 已公开的构建期 Key（可被 env 覆盖） */
const DEFAULT_KEY = 'HUSBZ-P7VEV-M3OPP-5OYDB-U6UDS-WCBIJ';
/** WebService Key 若配置了域名白名单，服务端请求必须带白名单内的 Referer 才会放行 */
const DEFAULT_REFERER = 'https://www.lindabang.cn/';
const route_matrix_1 = require("./route-matrix");
const cache = new Map();
/** 冷却截止时间：失败后一段时间内直接回退直线，不再请求腾讯 */
let cooldownUntil = 0;
function mapKey() {
    return process.env.QQ_MAP_KEY || process.env.VITE_QQMAP_KEY || DEFAULT_KEY;
}
/** 白名单 Referer：可用 QQ_MAP_REFERER 覆盖（换域名时无需改代码） */
function mapReferer() {
    return process.env.QQ_MAP_REFERER || DEFAULT_REFERER;
}
function cacheKey(points) {
    return points.map(p => `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`).join(';');
}
/**
 * 解码腾讯折线压缩数组：前两个数是绝对经纬度，之后每个数都是相对前两位的增量（×1e6）。
 * 官方解码写法：从下标 2 开始 `coors[i] += coors[i-2] / 1e6` 的等价展开。
 */
function decodeTencentPolyline(polyline) {
    if (!Array.isArray(polyline) || polyline.length < 2)
        return [];
    const nums = polyline.map(v => Number(v));
    if (nums.some(n => !Number.isFinite(n)))
        return [];
    for (let i = 2; i < nums.length; i++) {
        nums[i] = nums[i - 2] + nums[i] / 1e6;
    }
    const points = [];
    for (let i = 0; i + 1 < nums.length; i += 2) {
        const lat = nums[i];
        const lng = nums[i + 1];
        // 越界值视为脏数据丢弃，避免折线画到地图外
        if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180)
            points.push({ lat, lng });
    }
    return points;
}
/**
 * 路线数据可信度：首尾点必须落在首末停靠点附近，且所有点都在停靠点包围盒内，
 * 防止接口返回错误城市/错误路线时把折线画到地图外。
 */
function isPlausiblePolyline(route, stops) {
    if (route.length < 2 || stops.length < 2)
        return false;
    if ((0, route_matrix_1.haversineMeters)(route[0], stops[0]) > MAX_ENDPOINT_DRIFT_M)
        return false;
    if ((0, route_matrix_1.haversineMeters)(route[route.length - 1], stops[stops.length - 1]) > MAX_ENDPOINT_DRIFT_M)
        return false;
    let minLat = Infinity;
    let maxLat = -Infinity;
    let minLng = Infinity;
    let maxLng = -Infinity;
    for (const p of stops) {
        minLat = Math.min(minLat, p.lat);
        maxLat = Math.max(maxLat, p.lat);
        minLng = Math.min(minLng, p.lng);
        maxLng = Math.max(maxLng, p.lng);
    }
    return route.every(p => p.lat >= minLat - BBOX_PAD_DEG && p.lat <= maxLat + BBOX_PAD_DEG
        && p.lng >= minLng - BBOX_PAD_DEG && p.lng <= maxLng + BBOX_PAD_DEG);
}
/** 请求单段骑行路线；失败/无路线返回 null（调用方整体回退直线） */
async function fetchSegment(from, to, key) {
    var _a, _b, _c;
    const url = `${ENDPOINT}/?from=${from.lat},${from.lng}&to=${to.lat},${to.lng}&key=${encodeURIComponent(key)}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
        const res = await fetch(url, { signal: controller.signal, headers: { Referer: mapReferer() } });
        if (!res.ok)
            return null;
        const json = await res.json();
        if ((json === null || json === void 0 ? void 0 : json.status) !== 0)
            return null;
        const decoded = decodeTencentPolyline((_c = (_b = (_a = json === null || json === void 0 ? void 0 : json.result) === null || _a === void 0 ? void 0 : _a.routes) === null || _b === void 0 ? void 0 : _b[0]) === null || _c === void 0 ? void 0 : _c.polyline);
        return decoded.length >= 2 ? decoded : null;
    }
    finally {
        clearTimeout(timer);
    }
}
/**
 * 多站全程折线：按顺序对相邻停靠点逐段取骑行路线并拼接。
 * 任一段失败 → 返回 null（前端回退直线连线）。
 */
async function tencentRoutePolyline(points) {
    const key = mapKey();
    if (!key || points.length < 2)
        return null;
    const ck = cacheKey(points);
    const hit = cache.get(ck);
    if (hit && hit.expiresAt > Date.now())
        return hit.points;
    // 额度耗尽/网络异常后的冷却期内直接回退，避免反复请求继续消耗配额
    if (cooldownUntil > Date.now())
        return null;
    const merged = [{ lat: points[0].lat, lng: points[0].lng }];
    try {
        for (let i = 0; i < points.length - 1; i++) {
            const seg = await fetchSegment(points[i], points[i + 1], key);
            if (!seg) {
                cooldownUntil = Date.now() + FAIL_COOLDOWN_MS;
                return null;
            }
            for (const p of seg) {
                const last = merged[merged.length - 1];
                // 相邻段首尾点重合（同一停靠点），跳过重复点避免折线抖动
                if (last && Math.abs(last.lat - p.lat) < 1e-7 && Math.abs(last.lng - p.lng) < 1e-7)
                    continue;
                merged.push(p);
            }
        }
    }
    catch (_a) {
        cooldownUntil = Date.now() + FAIL_COOLDOWN_MS;
        return null;
    }
    // 数据校验：首尾偏离停靠点或越出包围盒视为异常路线，回退直线
    if (!isPlausiblePolyline(merged, points)) {
        cooldownUntil = Date.now() + FAIL_COOLDOWN_MS;
        return null;
    }
    cache.set(ck, { expiresAt: Date.now() + CACHE_TTL_MS, points: merged });
    if (cache.size > CACHE_MAX_ENTRIES) {
        const oldest = cache.keys().next().value;
        if (oldest !== undefined)
            cache.delete(oldest);
    }
    return merged;
}
/** 单测用：清空缓存与失败冷却 */
function clearRoutePolylineCache() {
    cache.clear();
    cooldownUntil = 0;
}
//# sourceMappingURL=tencent-route.js.map