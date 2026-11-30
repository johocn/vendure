"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.RelayStatsResolver = void 0;
const graphql_1 = require("@nestjs/graphql");
const core_1 = require("@vendure/core");
const relay_staffing_service_1 = require("./relay-staffing.service");
const relay_stats_service_1 = require("./relay-stats.service");
const permissions_1 = require("./permissions");
let RelayStatsResolver = class RelayStatsResolver {
    constructor(stats, staffing) {
        this.stats = stats;
        this.staffing = staffing;
    }
    /** R1 接力专项看板（P2-3）：分段准时/交接等待/预约覆盖与兑现/丢餐率/单均成本 */
    async campusRelayStats(ctx, range) {
        return this.stats.stats(ctx, range);
    }
    /** 驻点排班建议（P2-4）：近 4 周同星期几同时段单量 → 建议人数与当前打标缺口；date 缺省=明天 */
    async campusRelayStaffingPlan(ctx, date) {
        return this.staffing.plan(ctx, date);
    }
};
exports.RelayStatsResolver = RelayStatsResolver;
__decorate([
    (0, graphql_1.Query)(),
    (0, core_1.Allow)(permissions_1.CampusPermissions.CampusViewDispatch),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)({ name: 'range', nullable: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext, String]),
    __metadata("design:returntype", Promise)
], RelayStatsResolver.prototype, "campusRelayStats", null);
__decorate([
    (0, graphql_1.Query)(),
    (0, core_1.Allow)(permissions_1.CampusPermissions.CampusViewDispatch),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)({ name: 'date', nullable: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext, String]),
    __metadata("design:returntype", Promise)
], RelayStatsResolver.prototype, "campusRelayStaffingPlan", null);
exports.RelayStatsResolver = RelayStatsResolver = __decorate([
    (0, graphql_1.Resolver)(),
    __metadata("design:paramtypes", [relay_stats_service_1.RelayStatsService,
        relay_staffing_service_1.RelayStaffingService])
], RelayStatsResolver);
//# sourceMappingURL=relay-stats.resolver.js.map