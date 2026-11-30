/** 无人历史数据时的准点率中性值（不奖不罚） */
export declare const NEUTRAL_ON_TIME_RATE = 85;
export interface ScoringRider {
    id: number;
    /** 信用分（0-100） */
    credit: number;
    /** 当前在途负载（单） */
    load: number;
    /** 近 30 天准时率（0-100），null=无样本 */
    onTimeRate?: number | null;
    /** 该单目的楼栋的历史完成单量（熟练度） */
    familiarOrders?: number;
    /** 驻点标签：与订单交接点一致时加分 */
    stationPoint?: string | null;
    /** 最近上报位置 */
    lat?: number | null;
    lng?: number | null;
}
export interface ScoringOrder {
    buildingId?: string | null;
    handoverPointName?: string | null;
    /** 取货点（接力单=交接点，R3=店铺坐标）；缺省不计算顺路度 */
    pickup?: {
        lat: number;
        lng: number;
    } | null;
}
/**
 * 调度 2.0 加权评分（P2-1，纯函数）：信用分为基础，叠加准点率、楼栋熟练度、驻点匹配，
 * 再扣负载与取货距离。默认权重保持「信用分 100 vs 90 → 高信用优先」与「负载 +1 ≈ 12 分」
 * 的既有行为，避免上线首日派单口径突变。
 */
export declare function scoreRider(rider: ScoringRider, order: ScoringOrder): number;
/** 从候选骑手中选最优：分数高者优先；同分再比负载低、信用高、id 小（结果确定可测） */
export declare function pickRiderForOrder<T extends ScoringRider>(riders: T[], order: ScoringOrder): T | null;
