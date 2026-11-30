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
exports.P51HandoverEvidenceMigration = exports.p51HandoverEvidenceSql = void 0;
// p51（2026-11-26）：R1 接力升级 P1-6 交接取证落库。
// 订单新增：第二段取货拍照存证（pickupPhotos 为 string[] 自定义字段，物理列 simple-array → text）。
// Vendure 规则：customFields + 首字母大写 + 其余小写；生产 synchronize=false，这里幂等补列。
const common_1 = require("@nestjs/common");
const typeorm_1 = require("@nestjs/typeorm");
const typeorm_2 = require("typeorm");
exports.p51HandoverEvidenceSql = `
ALTER TABLE "order" ADD COLUMN IF NOT EXISTS "customFieldsPickupphotos" text;
ALTER TABLE "order" ADD COLUMN IF NOT EXISTS "customFieldsPickupphotoat" timestamptz;
`;
let P51HandoverEvidenceMigration = class P51HandoverEvidenceMigration {
    constructor(connection) {
        this.connection = connection;
    }
    async onApplicationBootstrap() {
        var _a;
        try {
            const qr = this.connection.createQueryRunner();
            try {
                const statements = exports.p51HandoverEvidenceSql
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
            console.error('[P51HandoverEvidenceMigration] failed:', (_a = e === null || e === void 0 ? void 0 : e.message) !== null && _a !== void 0 ? _a : e);
        }
    }
};
exports.P51HandoverEvidenceMigration = P51HandoverEvidenceMigration;
exports.P51HandoverEvidenceMigration = P51HandoverEvidenceMigration = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, typeorm_1.InjectConnection)()),
    __metadata("design:paramtypes", [typeorm_2.Connection])
], P51HandoverEvidenceMigration);
//# sourceMappingURL=p51-handover-evidence.js.map