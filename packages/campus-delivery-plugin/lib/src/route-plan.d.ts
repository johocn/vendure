export type RouteStopKind = 'pickup' | 'dropoff';
export interface RoutePoint {
    name: string;
    address?: string | null;
    lat: number;
    lng: number;
}
/** 参与排序的单：取/送点已按接力段位解析完成；缺点的原因由调用方给出 */
export interface RoutePlanOrder {
    orderId: string;
    orderCode: string;
    deliveryStatus: 'assigned' | 'in_progress';
    /** 接力段位：1=店铺→交接点，2=交接点→楼栋；非接力单恒为 1 */
    leg: 1 | 2;
    pickup: RoutePoint | null;
    dropoff: RoutePoint | null;
    /** 催单加权：在代价里给予固定惩罚，促使尽早完成 */
    urged?: boolean;
    /** 送达时段截止（epoch ms，取 delivery_slot 结束时间）；只作用于送达停靠点 */
    deadlineAt?: number | null;
    /** pickup 为 null 时的可读原因（缺店铺坐标 / 缺交接点坐标等） */
    pickupMissingReason?: string;
    /** dropoff 为 null 时的可读原因 */
    dropoffMissingReason?: string;
}
export interface RoutePlanSkipped {
    orderId: string;
    orderCode: string;
    reason: string;
}
export interface RoutePlanOp {
    orderId: string;
    orderCode: string;
    kind: RouteStopKind;
    leg: 1 | 2;
}
export interface PlannedRouteStop {
    /** 1 起的物理停靠顺序 */
    seq: number;
    name: string;
    address: string | null;
    lat: number;
    lng: number;
    /** 同一坐标合并后的操作，取货在前、送达在后 */
    ops: RoutePlanOp[];
    /** 到达该站的累计预计时间（分钟），含此前各站服务时长 */
    etaMin: number;
    /** 预计比时段截止晚多少分钟；0 表示未超时或无截止 */
    lateMin: number;
}
export interface RoutePlanResult {
    stops: PlannedRouteStop[];
    totalDistanceM: number;
    estMinutes: number;
    source: 'dp' | 'greedy_2opt' | 'empty';
    skipped: RoutePlanSkipped[];
}
export interface PlanOptions {
    /** 骑手当前位置（可选）；缺省表示从第一站开始计费 */
    start?: {
        lat: number;
        lng: number;
    } | null;
    /** 规划基准时间（epoch ms），便于测试注入；缺省 Date.now() */
    now?: number;
}
/**
 * 规划多单路线（同步版，直线距离 × 路网系数）。
 * @param orders 已解析取/送点的在途单
 * @param opts.start 骑手当前位置（可选）；缺省表示从第一站开始计费
 * @param opts.now 规划基准时间（epoch ms），缺省 Date.now()
 */
export declare function planRoute(orders: RoutePlanOrder[], opts?: PlanOptions): RoutePlanResult;
export type DistanceMatrixProvider = (points: Array<{
    lat: number;
    lng: number;
}>) => Promise<number[][] | null>;
/**
 * 规划多单路线（异步版）：优先用外部真实路网矩阵（腾讯地图），
 * 返回 null / 维度不符 / 抛错时回退直线距离，绝不阻断导航。
 */
export declare function planRouteWithDistances(orders: RoutePlanOrder[], opts: PlanOptions, provider: DistanceMatrixProvider): Promise<RoutePlanResult>;
