"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.TencentProvider = void 0;
const API_BASE = 'https://apis.map.qq.com/ws';
/** 直辖市：腾讯直接返回区县，这里补一层虚拟「市」，保持省→市→区三级结构 */
const MUNICIPALITIES = {
    '110000': { adcode: '110100', name: '北京市', center: { lat: 39.905023, lng: 116.724502 } },
    '120000': { adcode: '120100', name: '天津市', center: { lat: 39.085318, lng: 117.201509 } },
    '310000': { adcode: '310100', name: '上海市', center: { lat: 31.230525, lng: 121.473667 } },
    '500000': { adcode: '500100', name: '重庆市', center: { lat: 29.563009, lng: 106.551556 } },
};
/** 虚拟市 adcode → 真实省级 adcode（查询下级时还原） */
const VIRTUAL_CITY_TO_PROVINCE = Object.fromEntries(Object.entries(MUNICIPALITIES).map(([province, city]) => [city.adcode, province]));
/** 腾讯 geocoder level（数字）→ 内部精度级别 */
function mapTencentLevel(level) {
    const n = Number(level);
    if (!Number.isFinite(n))
        return 'street';
    if (n >= 8)
        return 'door';
    if (n === 7)
        return 'poi';
    if (n >= 5)
        return 'street';
    if (n === 4)
        return 'district';
    return 'city';
}
/** 腾讯 WebService 的 Key 有来源域名白名单：必须带 Referer，否则返回 110 */
function refererHeader(referer) {
    if (!referer)
        return {};
    return { Referer: referer.endsWith('/') ? referer : `${referer}/` };
}
class TencentProvider {
    constructor() {
        this.name = 'tencent';
    }
    getSdkLoaderUrl(apiKey) {
        return `https://map.qq.com/api/gljs?v=1.exp&key=${encodeURIComponent(apiKey)}`;
    }
    async request(path, params, apiKey, referer, timeoutMs = 5000) {
        var _a;
        const url = new URL(`${API_BASE}${path}`);
        url.searchParams.set('key', apiKey);
        for (const [k, v] of Object.entries(params))
            url.searchParams.set(k, v);
        // 外部 API 必须带超时，避免拖死调用链路
        const res = await fetch(url, {
            headers: refererHeader(referer),
            signal: AbortSignal.timeout(timeoutMs),
        });
        if (!res.ok) {
            throw new Error(`腾讯地图请求失败: HTTP ${res.status}`);
        }
        const data = await res.json();
        if ((data === null || data === void 0 ? void 0 : data.status) !== 0) {
            throw new Error(`腾讯地图请求失败: ${(_a = data === null || data === void 0 ? void 0 : data.message) !== null && _a !== void 0 ? _a : data === null || data === void 0 ? void 0 : data.status}`);
        }
        return data.result;
    }
    async fetchDistricts(parentAdcode, apiKey, referer) {
        var _a, _b;
        // 无父级：拉取省级列表
        if (!parentAdcode) {
            const result = await this.request('/district/v1/list', {}, apiKey, referer);
            const list = (_a = result === null || result === void 0 ? void 0 : result[0]) !== null && _a !== void 0 ? _a : [];
            return list.map(d => {
                var _a, _b;
                return ({
                    adcode: String(d.id),
                    name: d.fullname || d.name,
                    level: 'province',
                    center: { lat: Number((_a = d.location) === null || _a === void 0 ? void 0 : _a.lat), lng: Number((_b = d.location) === null || _b === void 0 ? void 0 : _b.lng) },
                });
            });
        }
        // 直辖市虚拟市：腾讯没有对应 id，改用省级 id 查区县
        const queryId = VIRTUAL_CITY_TO_PROVINCE[parentAdcode];
        if (queryId) {
            const children = await this.fetchDistricts(queryId, apiKey, referer);
            return children.map(c => (Object.assign(Object.assign({}, c), { level: 'district' })));
        }
        const result = await this.request('/district/v1/getchildren', { id: parentAdcode }, apiKey, referer);
        const list = (_b = result === null || result === void 0 ? void 0 : result[0]) !== null && _b !== void 0 ? _b : [];
        const isProvince = /0000$/.test(parentAdcode);
        return list.map(d => {
            var _a, _b;
            const adcode = String(d.id);
            return {
                adcode,
                name: d.fullname || d.name,
                level: (isProvince && /00$/.test(adcode) ? 'city' : 'district'),
                center: { lat: Number((_a = d.location) === null || _a === void 0 ? void 0 : _a.lat), lng: Number((_b = d.location) === null || _b === void 0 ? void 0 : _b.lng) },
            };
        });
    }
    async reverseGeocode(lat, lng, apiKey, referer) {
        var _a, _b;
        const result = await this.request('/geocoder/v1/', { location: `${lat},${lng}`, get_poi: '0' }, apiKey, referer);
        const c = (_a = result === null || result === void 0 ? void 0 : result.address_component) !== null && _a !== void 0 ? _a : {};
        return {
            province: c.province || null,
            // 直辖市场景腾讯 city 可能为空，用 province 兜底
            city: c.city || c.province || null,
            district: c.district || null,
            street: c.street || null,
            formattedAddress: (_b = result === null || result === void 0 ? void 0 : result.address) !== null && _b !== void 0 ? _b : '',
        };
    }
    async geocode(input, apiKey, timeoutMs = 1500, referer) {
        var _a, _b, _c, _d, _e, _f;
        const params = { address: input.address };
        if (input.city)
            params.region = input.city;
        const result = await this.request('/geocoder/v1/', params, apiKey, referer, timeoutMs);
        const lat = Number((_a = result === null || result === void 0 ? void 0 : result.location) === null || _a === void 0 ? void 0 : _a.lat);
        const lng = Number((_b = result === null || result === void 0 ? void 0 : result.location) === null || _b === void 0 ? void 0 : _b.lng);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
            throw new Error('腾讯地理编码失败: 坐标格式异常');
        }
        const c = (_c = result === null || result === void 0 ? void 0 : result.address_components) !== null && _c !== void 0 ? _c : {};
        return {
            lat,
            lng,
            level: mapTencentLevel(result === null || result === void 0 ? void 0 : result.level),
            formattedAddress: (_d = result === null || result === void 0 ? void 0 : result.title) !== null && _d !== void 0 ? _d : input.address,
            province: c.province || null,
            city: c.city || c.province || null,
            district: c.district || null,
            adcode: (_f = (_e = result === null || result === void 0 ? void 0 : result.ad_info) === null || _e === void 0 ? void 0 : _e.adcode) !== null && _f !== void 0 ? _f : null,
        };
    }
}
exports.TencentProvider = TencentProvider;
//# sourceMappingURL=tencent-provider.js.map