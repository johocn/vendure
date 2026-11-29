import { Args, Query, Resolver } from '@nestjs/graphql';
import { Allow, Ctx, RequestContext } from '@vendure/core';
import { RelayStaffingService } from './relay-staffing.service';
import { RelayStatsService } from './relay-stats.service';
import { CampusPermissions } from './permissions';

@Resolver()
export class RelayStatsResolver {
    constructor(
        private stats: RelayStatsService,
        private staffing: RelayStaffingService,
    ) {}

    /** R1 接力专项看板（P2-3）：分段准时/交接等待/预约覆盖与兑现/丢餐率/单均成本 */
    @Query()
    @Allow(CampusPermissions.CampusViewDispatch as any)
    async campusRelayStats(
        @Ctx() ctx: RequestContext,
        @Args({ name: 'range', nullable: true }) range?: string,
    ) {
        return this.stats.stats(ctx, range);
    }

    /** 驻点排班建议（P2-4）：近 4 周同星期几同时段单量 → 建议人数与当前打标缺口；date 缺省=明天 */
    @Query()
    @Allow(CampusPermissions.CampusViewDispatch as any)
    async campusRelayStaffingPlan(
        @Ctx() ctx: RequestContext,
        @Args({ name: 'date', nullable: true }) date?: string,
    ) {
        return this.staffing.plan(ctx, date);
    }
}
