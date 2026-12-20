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
exports.P56SchoolHierarchyMigration = exports.p56SchoolHierarchySql = void 0;
// p56（2026-12-19）：学校层级落地。
// 1) 新建 campus_school（学校：学校 → 校区(campus_zone) → 楼栋(campus_building)）；
// 2) campus_zone 补 schoolId（校区归属学校）；
// 3) Address 补 customFieldsSchoolId（地址挂了学校才算校内地址，才允许按校区/楼栋改默认配送点并走 R1）。
// 生产 synchronize=false，故这里幂等补表/补列；历史数据保持 NULL，读取端降级为校外地址（单段直送）。
const common_1 = require("@nestjs/common");
const typeorm_1 = require("@nestjs/typeorm");
const typeorm_2 = require("typeorm");
exports.p56SchoolHierarchySql = `
CREATE TABLE IF NOT EXISTS campus_school (
  id SERIAL PRIMARY KEY, "createdAt" timestamptz DEFAULT now(), "updatedAt" timestamptz DEFAULT now(),
  name varchar(255) NOT NULL, "channelId" int NOT NULL,
  enabled boolean NOT NULL DEFAULT true, sort int NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS idx_campus_school_channel ON campus_school ("channelId");
ALTER TABLE campus_zone ADD COLUMN IF NOT EXISTS "schoolId" int;
-- Vendure 自定义字段列名规则：customFields + 字段名首字母大写、其余全部小写（schoolId → customFieldsSchoolid）
ALTER TABLE address ADD COLUMN IF NOT EXISTS "customFieldsSchoolid" varchar(255);
-- 兼容早期误建的驼峰列（无代码引用，直接清理）
ALTER TABLE address DROP COLUMN IF EXISTS "customFieldsSchoolId";
`;
let P56SchoolHierarchyMigration = class P56SchoolHierarchyMigration {
    constructor(connection) {
        this.connection = connection;
    }
    async onApplicationBootstrap() {
        var _a;
        try {
            const qr = this.connection.createQueryRunner();
            try {
                const statements = exports.p56SchoolHierarchySql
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
            console.error('[P56SchoolHierarchyMigration] failed:', (_a = e === null || e === void 0 ? void 0 : e.message) !== null && _a !== void 0 ? _a : e);
        }
    }
};
exports.P56SchoolHierarchyMigration = P56SchoolHierarchyMigration;
exports.P56SchoolHierarchyMigration = P56SchoolHierarchyMigration = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, typeorm_1.InjectConnection)()),
    __metadata("design:paramtypes", [typeorm_2.Connection])
], P56SchoolHierarchyMigration);
//# sourceMappingURL=p56-school-hierarchy.js.map