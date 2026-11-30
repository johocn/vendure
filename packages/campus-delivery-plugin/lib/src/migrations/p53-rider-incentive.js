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
exports.P53RiderIncentiveMigration = exports.p53RiderIncentiveSql = void 0;
// p53（2026-11-26）：P3 配送体系升级 —— 骑手动态激励 + 外部快递 ETA。
// 1) campus_fulfillment_config.riderIncentive：高峰/预约兑现/冲单奖配置（simple-json → jsonb）
// 2) rider_earning.bonus / bonusNote：激励金额与命中原因（已计入 amount，仅展示/对账）
// 3) order.thirdPartyEtaMinutes / thirdPartyEtaAt：外部快递下单返回的预计送达时长与时刻，
//    用于第一段 ETA（leg1EtaAt）与预约窗口展示。
// Vendure 自定义字段物理列规则：customFields + 首字母大写 + 其余小写。生产 synchronize=false，这里幂等补列。
const common_1 = require("@nestjs/common");
const typeorm_1 = require("@nestjs/typeorm");
const typeorm_2 = require("typeorm");
exports.p53RiderIncentiveSql = `
ALTER TABLE "campus_fulfillment_config" ADD COLUMN IF NOT EXISTS "riderIncentive" text;
ALTER TABLE "campus_fulfillment_config" ALTER COLUMN "riderIncentive" TYPE text USING "riderIncentive"::text;
ALTER TABLE "rider_earning" ADD COLUMN IF NOT EXISTS "bonus" int NOT NULL DEFAULT 0;
ALTER TABLE "rider_earning" ADD COLUMN IF NOT EXISTS "bonusNote" varchar(255);
ALTER TABLE "rider_earning" ALTER COLUMN "bonusNote" TYPE varchar(255);
ALTER TABLE "order" ADD COLUMN IF NOT EXISTS "customFieldsThirdpartyetaminutes" int;
ALTER TABLE "order" ADD COLUMN IF NOT EXISTS "customFieldsThirdpartyetaat" timestamptz;
`;
let P53RiderIncentiveMigration = class P53RiderIncentiveMigration {
    constructor(connection) {
        this.connection = connection;
    }
    async onApplicationBootstrap() {
        var _a;
        try {
            const qr = this.connection.createQueryRunner();
            try {
                const statements = exports.p53RiderIncentiveSql
                    .split(';')
                    .map(s => s.trim())
                    .filter(Boolean);
                for (const statement of statements) {
                    await qr.query(statement);
                }
            }
            finally {
                await qr.release();
            }
        }
        catch (e) {
            // 不阻塞启动，等待下次启动重试（与其它启动迁移一致）
            // eslint-disable-next-line no-console
            console.error('[P53RiderIncentiveMigration] failed:', (_a = e === null || e === void 0 ? void 0 : e.message) !== null && _a !== void 0 ? _a : e);
        }
    }
};
exports.P53RiderIncentiveMigration = P53RiderIncentiveMigration;
exports.P53RiderIncentiveMigration = P53RiderIncentiveMigration = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, typeorm_1.InjectConnection)()),
    __metadata("design:paramtypes", [typeorm_2.Connection])
], P53RiderIncentiveMigration);
//# sourceMappingURL=p53-rider-incentive.js.map