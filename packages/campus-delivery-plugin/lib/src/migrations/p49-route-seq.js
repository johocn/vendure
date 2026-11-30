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
exports.P49RouteSeqMigration = exports.p49RouteSeqSql = void 0;
// p49（2026-11-25）：多单路线顺序落库。
// 订单新增 customFields pickupsSeq/dropoffSeq 的物理列（Vendure 规则：customFields + 首字母大写其余小写），
// 由路线规划回写，骑手任务列表按该序号排序；无路线/未规划时保持 NULL 并回退下单时间倒序。
// 生产 synchronize=false，这里幂等补列，保证首次查询前列已存在。
const common_1 = require("@nestjs/common");
const typeorm_1 = require("@nestjs/typeorm");
const typeorm_2 = require("typeorm");
exports.p49RouteSeqSql = `
ALTER TABLE "order" ADD COLUMN IF NOT EXISTS "customFieldsPickupseq" int;
ALTER TABLE "order" ADD COLUMN IF NOT EXISTS "customFieldsDropoffseq" int;
`;
let P49RouteSeqMigration = class P49RouteSeqMigration {
    constructor(connection) {
        this.connection = connection;
    }
    async onApplicationBootstrap() {
        var _a;
        try {
            const qr = this.connection.createQueryRunner();
            try {
                const statements = exports.p49RouteSeqSql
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
            console.error('[P49RouteSeqMigration] failed:', (_a = e === null || e === void 0 ? void 0 : e.message) !== null && _a !== void 0 ? _a : e);
        }
    }
};
exports.P49RouteSeqMigration = P49RouteSeqMigration;
exports.P49RouteSeqMigration = P49RouteSeqMigration = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, typeorm_1.InjectConnection)()),
    __metadata("design:paramtypes", [typeorm_2.Connection])
], P49RouteSeqMigration);
//# sourceMappingURL=p49-route-seq.js.map