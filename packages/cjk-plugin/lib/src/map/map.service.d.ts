import { ChannelService, RequestContext } from '@vendure/core';
import { DistrictNode, GeocodeInput, GeocodeResult, ReverseGeocodeResult } from './map-provider';
import { MapProviderRegistry } from './map-provider-registry';
export declare class MapService {
    private registry;
    private channelService;
    constructor(registry: MapProviderRegistry, channelService: ChannelService);
    /**
     * 从 Channel 的 customFields.mapConfig 读取配置
     * - 传入 channelId 时读指定 channel
     * - 否则优先用当前 channel，回退到默认 Channel
     * 读出的 raw 加密 config 解密后再返回
     */
    private getConfigForChannel;
    /**
     * 包装 provider 调用，捕获 i18n 错误并翻译
     */
    private callProvider;
    private getProvider;
    /**
     * 请求来源（Referer）：腾讯等厂商按域名白名单校验服务端调用。
     * 优先取来源页，其次按请求 Host 拼出站点地址。
     */
    private refererOf;
    /**
     * 掩码 apiKey，用于 channelMapConfig 查询（展示用）
     */
    maskApiKey(key: string): string;
    getDistricts(ctx: RequestContext, parentAdcode: string | null): Promise<DistrictNode[]>;
    reverseGeocode(ctx: RequestContext, lat: number, lng: number): Promise<ReverseGeocodeResult>;
    /**
     * 正向地理编码：地址文本 → 坐标。
     * 购物助手等聊天场景需快速失败，默认超时 1.5s；后台批量补录可传更长超时。
     */
    geocode(ctx: RequestContext, input: GeocodeInput, timeoutMs?: number): Promise<GeocodeResult>;
    getSdkConfig(ctx: RequestContext): Promise<{
        provider: string;
        sdkUrl: string;
        hasConfigured: boolean;
    }>;
    getChannelMapConfig(ctx: RequestContext, channelId?: string): Promise<{
        provider: string;
        apiKey: string;
        hasConfigured: boolean;
    }>;
}
