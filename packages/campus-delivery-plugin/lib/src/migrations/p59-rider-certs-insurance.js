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
exports.P59RiderCertsInsuranceMigration = exports.p59RiderCertsInsuranceSql = void 0;
// p59（2026-12-20）：骑手入驻三证 + 角色 + 保险布尔。
// 1) riderStudentCardImg：学生证照片（与身份证/健康证照片「至少一张」）；
// 2) riderRoles：后台可选角色（CSV）：owned=邻达帮骑手、campus=拾光传信者，可多选；
// 3) riderHasInsurance：「是否有保险」布尔（与保险单号/到期日相互独立）。
// 生产 synchronize=false，故这里幂等补列；失败不阻塞启动，下次启动重试。
const common_1 = require("@nestjs/common");
const typeorm_1 = require("@nestjs/typeorm");
const typeorm_2 = require("typeorm");
exports.p59RiderCertsInsuranceSql = `
ALTER TABLE customer ADD COLUMN IF NOT EXISTS "customFieldsRiderstudentcardimg" character varying(255);
ALTER TABLE customer ADD COLUMN IF NOT EXISTS "customFieldsRiderroles" character varying(255);
ALTER TABLE customer ADD COLUMN IF NOT EXISTS "customFieldsRiderhasinsurance" boolean;
-- 与 Vendure 实体默认定义对齐（string → varchar(255)、boolean 无默认值），避免每次启动报结构漂移
ALTER TABLE customer ALTER COLUMN "customFieldsRiderstudentcardimg" TYPE character varying(255);
ALTER TABLE customer ALTER COLUMN "customFieldsRiderroles" TYPE character varying(255);
ALTER TABLE customer ALTER COLUMN "customFieldsRiderhasinsurance" DROP DEFAULT;
`;
let P59RiderCertsInsuranceMigration = class P59RiderCertsInsuranceMigration {
    constructor(connection) {
        this.connection = connection;
    }
    async onApplicationBootstrap() {
        var _a;
        try {
            const qr = this.connection.createQueryRunner();
            try {
                const statements = exports.p59RiderCertsInsuranceSql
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
            console.error('[P59RiderCertsInsuranceMigration] failed:', (_a = e === null || e === void 0 ? void 0 : e.message) !== null && _a !== void 0 ? _a : e);
        }
    }
};
exports.P59RiderCertsInsuranceMigration = P59RiderCertsInsuranceMigration;
exports.P59RiderCertsInsuranceMigration = P59RiderCertsInsuranceMigration = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, typeorm_1.InjectConnection)()),
    __metadata("design:paramtypes", [typeorm_2.Connection])
], P59RiderCertsInsuranceMigration);
//# sourceMappingURL=p59-rider-certs-insurance.js.map