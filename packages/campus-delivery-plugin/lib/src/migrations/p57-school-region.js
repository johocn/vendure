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
exports.P57SchoolRegionMigration = exports.p57SchoolRegionSql = void 0;
// p57（2026-12-20）：学校补省市区，用于 C 端地址页按「省+市+区」过滤学校，避免学校多时选择低效。
// 1) campus_school 补 province / city（单市）与 districts（覆盖区县，逗号分隔：大学可能横跨两个区）；
// 2) 历史学校保持 NULL：读取端在「没有任何学校命中当前地区」时才回退展示全部，避免选不到学校。
// 生产 synchronize=false，故这里幂等补列。
const common_1 = require("@nestjs/common");
const typeorm_1 = require("@nestjs/typeorm");
const typeorm_2 = require("typeorm");
exports.p57SchoolRegionSql = `
ALTER TABLE campus_school ADD COLUMN IF NOT EXISTS province varchar(64);
ALTER TABLE campus_school ADD COLUMN IF NOT EXISTS city varchar(64);
ALTER TABLE campus_school ADD COLUMN IF NOT EXISTS districts varchar(255);
`;
let P57SchoolRegionMigration = class P57SchoolRegionMigration {
    constructor(connection) {
        this.connection = connection;
    }
    async onApplicationBootstrap() {
        var _a;
        try {
            const qr = this.connection.createQueryRunner();
            try {
                const statements = exports.p57SchoolRegionSql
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
            console.error('[P57SchoolRegionMigration] failed:', (_a = e === null || e === void 0 ? void 0 : e.message) !== null && _a !== void 0 ? _a : e);
        }
    }
};
exports.P57SchoolRegionMigration = P57SchoolRegionMigration;
exports.P57SchoolRegionMigration = P57SchoolRegionMigration = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, typeorm_1.InjectConnection)()),
    __metadata("design:paramtypes", [typeorm_2.Connection])
], P57SchoolRegionMigration);
//# sourceMappingURL=p57-school-region.js.map