import { DistrictNode, GeocodeInput, GeocodeResult, MapProvider, ReverseGeocodeResult } from '../map-provider';
export declare class TencentProvider implements MapProvider {
    readonly name: "tencent";
    getSdkLoaderUrl(apiKey: string): string;
    private request;
    fetchDistricts(parentAdcode: string | null, apiKey: string, referer?: string): Promise<DistrictNode[]>;
    reverseGeocode(lat: number, lng: number, apiKey: string, referer?: string): Promise<ReverseGeocodeResult>;
    geocode(input: GeocodeInput, apiKey: string, timeoutMs?: number, referer?: string): Promise<GeocodeResult>;
}
