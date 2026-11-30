import { ID, RequestContext, TransactionalConnection } from '@vendure/core';
import { RiderService } from './rider.service';
import { RiderOpsService } from './rider-ops.service';
import { RoutePlanResult } from './route-plan';
/** 全程路线折线：source=tencent 为真实路网，straight 为停靠点直线回退 */
export interface RouteTrackResult {
    points: Array<{
        lat: number;
        lng: number;
    }>;
    source: 'tencent' | 'straight';
}
/**
 * 多单路径排序（先取后送）服务。
 *
 * 取货/送达点解析直接复用 RiderOpsService.riderNav，确保排序结果与骑手手动点导航
 * 看到的目标点完全一致（含接力段位、交接点、店铺快照坐标）。
 * 任一单解析失败（状态已变化/缺坐标）只跳过该单，不影响整体规划。
 */
export declare class CampusRoutePlanService {
    private readonly connection;
    private readonly riderService;
    private readonly riderOps;
    constructor(connection: TransactionalConnection, riderService: RiderService, riderOps: RiderOpsService);
    planForRider(ctx: RequestContext, opts?: {
        groupId?: ID | null;
        orderIds?: ID[] | null;
    }): Promise<RoutePlanResult>;
    /**
     * 全程路线折线：先按先取后送排序，再把停靠点串成一条完整路径。
     * 腾讯骑行不支持多途经点，按相邻停靠点逐段拼接；任一段失败回退直线连线。
     */
    trackForRider(ctx: RequestContext, opts?: {
        groupId?: ID | null;
        orderIds?: ID[] | null;
    }): Promise<RouteTrackResult>;
    /** 顺序回写：任务列表按 pickupSeq/dropoffSeq 排序；跳过/已完成的单置空，避免残留旧顺序 */
    private persistSeq;
    /** 送达时段截止：delivery_slot 结束时间（Asia/Shanghai）；表缺失/查询失败则返回空表不启用约束 */
    private loadSlotDeadlines;
}
