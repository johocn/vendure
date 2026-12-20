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
exports.P58RiderApplyChannelMigration = exports.p58RiderApplyChannelSql = void 0;
// p58（2026-12-20）：骑手审核平台化（方案 A）。
// 1) customer 增「申请来源店铺」两列，平台跨渠道审核时展示/追溯骑手从哪家店提交；
// 2) 历史申请没有该信息，保持 NULL（前端显示 —），不影响审核。
// 生产 synchronize=false，故这里幂等补列。
const common_1 = require("@nestjs/common");
const typeorm_1 = require("@nestjs/typeorm");
const typeorm_2 = require("typeorm");
exports.p58RiderApplyChannelSql = `
ALTER TABLE customer ADD COLUMN IF NOT EXISTS "customFieldsRiderapplychannelid" integer;
ALTER TABLE customer ADD COLUMN IF NOT EXISTS "customFieldsRiderapplychannelname" character varying(255);
`;
let P58RiderApplyChannelMigration = class P58RiderApplyChannelMigration {
    constructor(connection) {
        this.connection = connection;
    }
    async onApplicationBootstrap() {
        var _a;
        try {
            const qr = this.connection.createQueryRunner();
            try {
                const statements = exports.p58RiderApplyChannelSql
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
            // 不阻塞启动，下次启动重试（与其它启动迁移一致）
            // eslint-disable-next-line no-console
            console.error('[P58RiderApplyChannelMigration] failed:', (_a = e === null || e === void 0 ? void 0 : e.message) !== null && _a !== void 0 ? _a : e);
        }
    }
};
exports.P58RiderApplyChannelMigration = P58RiderApplyChannelMigration;
exports.P58RiderApplyChannelMigration = P58RiderApplyChannelMigration = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, typeorm_1.InjectConnection)()),
    __metadata("design:paramtypes", [typeorm_2.Connection])
], P58RiderApplyChannelMigration);
//# sourceMappingURL=p58-rider-apply-channel.js.map