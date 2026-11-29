// e:\code\vendure\packages\cjk-plugin\src\map\providers\tencent-provider.ts
import { DistrictNode, GeocodeInput, GeocodeLevel, GeocodeResult, MapProvider, ReverseGeocodeResult } from '../map-provider';

const API_BASE = 'https://apis.map.qq.com/ws';

/** 直辖市：腾讯直接返回区县，这里补一层虚拟「市」，保持省→市→区三级结构 */
const MUNICIPALITIES: Record<string, { adcode: string; name: string; center: { lat: number; lng: number } }> = {
    '110000': { adcode: '110100', name: '北京市', center: { lat: 39.905023, lng: 116.724502 } },
    '120000': { adcode: '120100', name: '天津市', center: { lat: 39.085318, lng: 117.201509 } },
    '310000': { adcode: '310100', name: '上海市', center: { lat: 31.230525, lng: 121.473667 } },
    '500000': { adcode: '500100', name: '重庆市', center: { lat: 29.563009, lng: 106.551556 } },
};

/** 虚拟市 adcode → 真实省级 adcode（查询下级时还原） */
const VIRTUAL_CITY_TO_PROVINCE: Record<string, string> = Object.fromEntries(
    Object.entries(MUNICIPALITIES).map(([province, city]) => [city.adcode, province]),
);

/** 腾讯 geocoder level（数字）→ 内部精度级别 */
function mapTencentLevel(level?: number | string): GeocodeLevel {
    const n = Number(level);
    if (!Number.isFinite(n)) return 'street';
    if (n >= 8) return 'door';
    if (n === 7) return 'poi';
    if (n >= 5) return 'street';
    if (n === 4) return 'district';
    return 'city';
}

/** 腾讯 WebService 的 Key 有来源域名白名单：必须带 Referer，否则返回 110 */
function refererHeader(referer?: string): Record<string, string> {
    if (!referer) return {};
    return { Referer: referer.endsWith('/') ? referer : `${referer}/` };
}

export class TencentProvider implements MapProvider {
    readonly name = 'tencent' as const;

    getSdkLoaderUrl(apiKey: string): string {
        return `https://map.qq.com/api/gljs?v=1.exp&key=${encodeURIComponent(apiKey)}`;
    }

    private async request<T>(
        path: string,
        params: Record<string, string>,
        apiKey: string,
        referer?: string,
        timeoutMs = 5000,
    ): Promise<T> {
        const url = new URL(`${API_BASE}${path}`);
        url.searchParams.set('key', apiKey);
        for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
        // 外部 API 必须带超时，避免拖死调用链路
        const res = await fetch(url, {
            headers: refererHeader(referer),
            signal: AbortSignal.timeout(timeoutMs),
        });
        if (!res.ok) {
            throw new Error(`腾讯地图请求失败: HTTP ${res.status}`);
        }
        const data: any = await res.json();
        if (data?.status !== 0) {
            throw new Error(`腾讯地图请求失败: ${data?.message ?? data?.status}`);
        }
        return data.result as T;
    }

    async fetchDistricts(parentAdcode: string | null, apiKey: string, referer?: string): Promise<DistrictNode[]> {
        // 无父级：拉取省级列表
        if (!parentAdcode) {
            const result: any = await this.request('/district/v1/list', {}, apiKey, referer);
            const list: any[] = result?.[0] ?? [];
            return list.map(d => ({
                adcode: String(d.id),
                name: d.fullname || d.name,
                level: 'province' as const,
                center: { lat: Number(d.location?.lat), lng: Number(d.location?.lng) },
            }));
        }

        // 直辖市虚拟市：腾讯没有对应 id，改用省级 id 查区县
        const queryId = VIRTUAL_CITY_TO_PROVINCE[parentAdcode];
        if (queryId) {
            const children = await this.fetchDistricts(queryId, apiKey, referer);
            return children.map(c => ({ ...c, level: 'district' as const }));
        }

        const result: any = await this.request('/district/v1/getchildren', { id: parentAdcode }, apiKey, referer);
        const list: any[] = result?.[0] ?? [];
        const isProvince = /0000$/.test(parentAdcode);
        return list.map(d => {
            const adcode = String(d.id);
            return {
                adcode,
                name: d.fullname || d.name,
                level: (isProvince && /00$/.test(adcode) ? 'city' : 'district') as DistrictNode['level'],
                center: { lat: Number(d.location?.lat), lng: Number(d.location?.lng) },
            };
        });
    }

    async reverseGeocode(lat: number, lng: number, apiKey: string, referer?: string): Promise<ReverseGeocodeResult> {
        const result: any = await this.request(
            '/geocoder/v1/',
            { location: `${lat},${lng}`, get_poi: '0' },
            apiKey,
            referer,
        );
        const c = result?.address_component ?? {};
        return {
            province: c.province || null,
            // 直辖市场景腾讯 city 可能为空，用 province 兜底
            city: c.city || c.province || null,
            district: c.district || null,
            street: c.street || null,
            formattedAddress: result?.address ?? '',
        };
    }

    async geocode(input: GeocodeInput, apiKey: string, timeoutMs = 1500, referer?: string): Promise<GeocodeResult> {
        const params: Record<string, string> = { address: input.address };
        if (input.city) params.region = input.city;
        const result: any = await this.request('/geocoder/v1/', params, apiKey, referer, timeoutMs);
        const lat = Number(result?.location?.lat);
        const lng = Number(result?.location?.lng);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
            throw new Error('腾讯地理编码失败: 坐标格式异常');
        }
        const c = result?.address_components ?? {};
        return {
            lat,
            lng,
            level: mapTencentLevel(result?.level),
            formattedAddress: result?.title ?? input.address,
            province: c.province || null,
            city: c.city || c.province || null,
            district: c.district || null,
            adcode: result?.ad_info?.adcode ?? null,
        };
    }
}
