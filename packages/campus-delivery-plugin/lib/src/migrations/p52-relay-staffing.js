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
exports.P52RelayStaffingMigration = exports.p52RelayStaffingSql = void 0;
// p52（2026-11-26）：R1 接力升级 P2-4 驻点排班。
// Customer 新增：驻点骑手标签（交接点名称），用于排班缺口统计与调度驻点匹配；空=机动骑手。
// Vendure 规则：customFields + 首字母大写 + 其余小写；生产 synchronize=false，这里幂等补列。
const common_1 = require("@nestjs/common");
const typeorm_1 = require("@nestjs/typeorm");
const typeorm_2 = require("typeorm");
exports.p52RelayStaffingSql = `
ALTER TABLE "customer" ADD COLUMN IF NOT EXISTS "customFieldsRiderstationpoint" varchar(255);
ALTER TABLE "customer" ALTER COLUMN "customFieldsRiderstationpoint" TYPE varchar(255);
`;
let P52RelayStaffingMigration = class P52RelayStaffingMigration {
    constructor(connection) {
        this.connection = connection;
    }
    async onApplicationBootstrap() {
        var _a;
        try {
            const qr = this.connection.createQueryRunner();
            try {
                const statements = exports.p52RelayStaffingSql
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
            console.error('[P52RelayStaffingMigration] failed:', (_a = e === null || e === void 0 ? void 0 : e.message) !== null && _a !== void 0 ? _a : e);
        }
    }
};
exports.P52RelayStaffingMigration = P52RelayStaffingMigration;
exports.P52RelayStaffingMigration = P52RelayStaffingMigration = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, typeorm_1.InjectConnection)()),
    __metadata("design:paramtypes", [typeorm_2.Connection])
], P52RelayStaffingMigration);
//# sourceMappingURL=p52-relay-staffing.js.map