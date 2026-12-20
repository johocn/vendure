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
exports.P55StandardAddressMigration = exports.p55StandardAddressSql = void 0;
// p55（2026-12-19）：收货地址与快递/外卖标准地址对齐。
// 1) Address 补 district（Vendure 原生只有 province/city/streetLine1/streetLine2，缺区县）；
// 2) campus_building 补标准地址（省/市/区/详细地址），供 C 端「选楼栋自动回填省市区」。
// 生产 synchronize=false，故这里幂等补列；历史数据保持 NULL，读取端做降级。
const common_1 = require("@nestjs/common");
const typeorm_1 = require("@nestjs/typeorm");
const typeorm_2 = require("typeorm");
exports.p55StandardAddressSql = `
ALTER TABLE address ADD COLUMN IF NOT EXISTS "customFieldsDistrict" varchar(255);
ALTER TABLE campus_building ADD COLUMN IF NOT EXISTS "province" varchar(255);
ALTER TABLE campus_building ADD COLUMN IF NOT EXISTS "city" varchar(255);
ALTER TABLE campus_building ADD COLUMN IF NOT EXISTS "district" varchar(255);
ALTER TABLE campus_building ADD COLUMN IF NOT EXISTS "address" varchar(255);
`;
let P55StandardAddressMigration = class P55StandardAddressMigration {
    constructor(connection) {
        this.connection = connection;
    }
    async onApplicationBootstrap() {
        var _a;
        try {
            const qr = this.connection.createQueryRunner();
            try {
                const statements = exports.p55StandardAddressSql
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
            console.error('[P55StandardAddressMigration] failed:', (_a = e === null || e === void 0 ? void 0 : e.message) !== null && _a !== void 0 ? _a : e);
        }
    }
};
exports.P55StandardAddressMigration = P55StandardAddressMigration;
exports.P55StandardAddressMigration = P55StandardAddressMigration = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, typeorm_1.InjectConnection)()),
    __metadata("design:paramtypes", [typeorm_2.Connection])
], P55StandardAddressMigration);
//# sourceMappingURL=p55-standard-address.js.map