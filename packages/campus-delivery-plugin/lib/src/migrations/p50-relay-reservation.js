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
exports.P50RelayReservationMigration = exports.p50RelayReservationSql = void 0;
// p50（2026-11-26）：R1 接力升级 P0 落库。
// 订单新增：第一段 ETA、接力预约、分段计时、交接格口（P1 预留）等 customFields 的物理列。
// Vendure 规则：customFields + 首字母大写 + 其余小写；生产 synchronize=false，这里幂等补列。
// 落库字段是分段时效/预约覆盖率/兑现率的唯一口径，禁止只打日志。
const common_1 = require("@nestjs/common");
const typeorm_1 = require("@nestjs/typeorm");
const typeorm_2 = require("typeorm");
exports.p50RelayReservationSql = `
ALTER TABLE "order" ADD COLUMN IF NOT EXISTS "customFieldsLeg1etaat" timestamptz;
ALTER TABLE "order" ADD COLUMN IF NOT EXISTS "customFieldsLeg1etasource" varchar(255);
ALTER TABLE "order" ADD COLUMN IF NOT EXISTS "customFieldsLeg1dueat" timestamptz;
ALTER TABLE "order" ADD COLUMN IF NOT EXISTS "customFieldsLeg2dueat" timestamptz;
ALTER TABLE "order" ADD COLUMN IF NOT EXISTS "customFieldsRelayreservedriderid" varchar(255);
ALTER TABLE "order" ADD COLUMN IF NOT EXISTS "customFieldsRelayreservedat" timestamptz;
ALTER TABLE "order" ADD COLUMN IF NOT EXISTS "customFieldsRelayreserveexpireat" timestamptz;
ALTER TABLE "order" ADD COLUMN IF NOT EXISTS "customFieldsRelayacceptedat" timestamptz;
ALTER TABLE "order" ADD COLUMN IF NOT EXISTS "customFieldsRelaystalelevel" int DEFAULT 0;
ALTER TABLE "order" ADD COLUMN IF NOT EXISTS "customFieldsHandoverwaitsec" int;
ALTER TABLE "order" ADD COLUMN IF NOT EXISTS "customFieldsLeg1latereason" varchar(255);
ALTER TABLE "order" ADD COLUMN IF NOT EXISTS "customFieldsHandoverslot" varchar(255);
-- 历史库修正：早期 ADD COLUMN 用了不带长度的 varchar（TypeORM 实体期望 varchar(255)，
-- 否则启动时的 schema 漂移检查会报 DROP/ADD 未登记）。幂等：已是 varchar(255) 时无变化。
ALTER TABLE "order" ALTER COLUMN "customFieldsLeg1etasource" TYPE varchar(255);
ALTER TABLE "order" ALTER COLUMN "customFieldsRelayreservedriderid" TYPE varchar(255);
ALTER TABLE "order" ALTER COLUMN "customFieldsLeg1latereason" TYPE varchar(255);
ALTER TABLE "order" ALTER COLUMN "customFieldsHandoverslot" TYPE varchar(255);
`;
let P50RelayReservationMigration = class P50RelayReservationMigration {
    constructor(connection) {
        this.connection = connection;
    }
    async onApplicationBootstrap() {
        var _a;
        try {
            const qr = this.connection.createQueryRunner();
            try {
                const statements = exports.p50RelayReservationSql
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
            console.error('[P50RelayReservationMigration] failed:', (_a = e === null || e === void 0 ? void 0 : e.message) !== null && _a !== void 0 ? _a : e);
        }
    }
};
exports.P50RelayReservationMigration = P50RelayReservationMigration;
exports.P50RelayReservationMigration = P50RelayReservationMigration = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, typeorm_1.InjectConnection)()),
    __metadata("design:paramtypes", [typeorm_2.Connection])
], P50RelayReservationMigration);
//# sourceMappingURL=p50-relay-reservation.js.map