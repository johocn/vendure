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
export interface RouteCoord {
    lat: number;
    lng: number;
}
/**
 * 解码腾讯折线压缩数组：前两个数是绝对经纬度，之后每个数都是相对前两位的增量（×1e6）。
 * 官方解码写法：从下标 2 开始 `coors[i] += coors[i-2] / 1e6` 的等价展开。
 */
export declare function decodeTencentPolyline(polyline: unknown): RouteCoord[];
/**
 * 路线数据可信度：首尾点必须落在首末停靠点附近，且所有点都在停靠点包围盒内，
 * 防止接口返回错误城市/错误路线时把折线画到地图外。
 */
export declare function isPlausiblePolyline(route: RouteCoord[], stops: RouteCoord[]): boolean;
/**
 * 多站全程折线：按顺序对相邻停靠点逐段取骑行路线并拼接。
 * 任一段失败 → 返回 null（前端回退直线连线）。
 */
export declare function tencentRoutePolyline(points: RouteCoord[]): Promise<RouteCoord[] | null>;
/** 单测用：清空缓存与失败冷却 */
export declare function clearRoutePolylineCache(): void;
