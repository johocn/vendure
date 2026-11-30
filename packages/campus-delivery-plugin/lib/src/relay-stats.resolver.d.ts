import { RequestContext } from '@vendure/core';
import { RelayStaffingService } from './relay-staffing.service';
import { RelayStatsService } from './relay-stats.service';
export declare class RelayStatsResolver {
    private stats;
    private staffing;
    constructor(stats: RelayStatsService, staffing: RelayStaffingService);
    /** R1 接力专项看板（P2-3）：分段准时/交接等待/预约覆盖与兑现/丢餐率/单均成本 */
    campusRelayStats(ctx: RequestContext, range?: string): Promise<import("./relay-stats.service").RelayStatsPayload>;
    /** 驻点排班建议（P2-4）：近 4 周同星期几同时段单量 → 建议人数与当前打标缺口；date 缺省=明天 */
    campusRelayStaffingPlan(ctx: RequestContext, date?: string): Promise<import("./relay-staffing.service").StaffingPlan>;
}
