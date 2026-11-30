"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.tencentDistanceMatrix = tencentDistanceMatrix;
exports.clearDistanceMatrixCache = clearDistanceMatrixCache;
/**
 * 腾讯地图距离矩阵（骑行）：把「停靠点两两真实路网距离」批量取回来，供多单路线排序使用。
 *
 * 设计约定：
 *  - 没有 Key、网络失败、超时、返回结构异常 → 一律返回 null，由调用方回退直线距离；
 *  - 单个坐标对不可达（distance < 0）→ 该格用直线距离兜底，不拖垮整张矩阵；
 *  - 结果按坐标集合做 3 分钟内存缓存，骑手反复刷新路线不会重复打地图接口。
 */
const route_matrix_1 = require("./route-matrix");
const ENDPOINT = 'https://apis.map.qq.com/ws/distance/v1/matrix';
const MODE = 'bicycling';
/** 单次请求的最大元素数（起点数 × 终点数），超出则按行拆分 */
const MAX_ELEMENTS_PER_REQUEST = 100;
const TIMEOUT_MS = 3000;
const CACHE_TTL_MS = 3 * 60000;
const CACHE_MAX_ENTRIES = 100;
/** 腾讯地图 WebService Key：优先环境变量；缺省复用 H5 已公开的构建期 Key（可被 env 覆盖） */
const DEFAULT_KEY = 'HUSBZ-P7VEV-M3OPP-5OYDB-U6UDS-WCBIJ';
/** WebService Key 若配置了域名白名单，服务端请求必须带白名单内的 Referer 才会放行 */
const DEFAULT_REFERER = 'https://www.lindabang.cn/';
const ROAD_FACTOR = 1.3;
const cache = new Map();
/** 失败冷却：额度耗尽/网络异常后短时间内不再重试，避免反复消耗配额 */
const FAIL_COOLDOWN_MS = 60000;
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
function straightLine(a, b) {
    return (0, route_matrix_1.haversineMeters)(a, b) * ROAD_FACTOR;
}
/** 批量取距离矩阵；失败返回 null（调用方回退直线距离） */
async function tencentDistanceMatrix(points) {
    var _a;
    const key = mapKey();
    if (!key || points.length < 2)
        return null;
    const ck = cacheKey(points);
    const hit = cache.get(ck);
    if (hit && hit.expiresAt > Date.now())
        return hit.matrix;
    // 冷却期内直接回退直线，不再请求腾讯（避免额度耗尽时每个规划都打一次）
    if (cooldownUntil > Date.now())
        return null;
    const n = points.length;
    const matrix = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 0 : straightLine(points[i], points[j]))));
    const coords = points.map(p => `${p.lat},${p.lng}`);
    const rowsPerRequest = Math.max(1, Math.floor(MAX_ELEMENTS_PER_REQUEST / n));
    try {
        for (let start = 0; start < n; start += rowsPerRequest) {
            const from = coords.slice(start, start + rowsPerRequest);
            const url = `${ENDPOINT}?mode=${MODE}&from=${from.join(';')}&to=${coords.join(';')}&key=${encodeURIComponent(key)}`;
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
            let json;
            try {
                const res = await fetch(url, { signal: controller.signal, headers: { Referer: mapReferer() } });
                if (!res.ok) {
                    cooldownUntil = Date.now() + FAIL_COOLDOWN_MS;
                    return null;
                }
                json = await res.json();
            }
            finally {
                clearTimeout(timer);
            }
            if ((json === null || json === void 0 ? void 0 : json.status) !== 0 || !Array.isArray((_a = json === null || json === void 0 ? void 0 : json.result) === null || _a === void 0 ? void 0 : _a.rows)) {
                cooldownUntil = Date.now() + FAIL_COOLDOWN_MS;
                return null;
            }
            json.result.rows.forEach((row, ri) => {
                const originIndex = start + ri;
                const elements = Array.isArray(row === null || row === void 0 ? void 0 : row.elements) ? row.elements : [];
                elements.forEach((el, ei) => {
                    // 单起点/单终点时腾讯不返回 to 字段，此时元素顺序即 to 列表顺序
                    const to = (el === null || el === void 0 ? void 0 : el.to) == null ? ei : Number(el.to);
                    const distance = Number(el === null || el === void 0 ? void 0 : el.distance);
                    if (!Number.isInteger(to) || to < 0 || to >= n)
                        return;
                    if (!Number.isFinite(distance) || distance <= 0)
                        return; // 不可达/异常保留直线兜底
                    matrix[originIndex][to] = distance;
                });
            });
        }
    }
    catch (_b) {
        cooldownUntil = Date.now() + FAIL_COOLDOWN_MS;
        return null;
    }
    cache.set(ck, { expiresAt: Date.now() + CACHE_TTL_MS, matrix });
    if (cache.size > CACHE_MAX_ENTRIES) {
        const oldest = cache.keys().next().value;
        if (oldest !== undefined)
            cache.delete(oldest);
    }
    return matrix;
}
/** 单测用：清空缓存与失败冷却 */
function clearDistanceMatrixCache() {
    cache.clear();
    cooldownUntil = 0;
}
//# sourceMappingURL=tencent-distance-matrix.js.map