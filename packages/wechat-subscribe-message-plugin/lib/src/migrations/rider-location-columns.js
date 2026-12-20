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
exports.RiderLocationChannelColumnsMigration = exports.riderLocationChannelColumnsSql = void 0;
// 骑手位置提醒（一次性订阅）引入两个 Channel customFields：
// riderLocationTemplateId / riderLocationFieldKeys。
// 生产 synchronize:false，缺列会让任何 Channel 查询直接报 column does not exist（服务启动即崩），
// 故必须先补物理列。列名规则：customFields + 首字母大写其余小写。
// 幂等（IF NOT EXISTS），随服务启动执行；生产上线前另已手工执行同一 DDL。
const common_1 = require("@nestjs/common");
const typeorm_1 = require("@nestjs/typeorm");
const typeorm_2 = require("typeorm");
exports.riderLocationChannelColumnsSql = `
DO $$
BEGIN
  IF to_regclass('channel') IS NOT NULL THEN
    ALTER TABLE channel ADD COLUMN IF NOT EXISTS "customFieldsRiderlocationtemplateid" varchar(255);
    ALTER TABLE channel ADD COLUMN IF NOT EXISTS "customFieldsRiderlocationfieldkeys" varchar(255);
    ALTER TABLE channel ADD COLUMN IF NOT EXISTS "customFieldsRiderlocationurltemplate" varchar(255);
  END IF;
END $$;
`;
let RiderLocationChannelColumnsMigration = class RiderLocationChannelColumnsMigration {
    constructor(connection) {
        this.connection = connection;
    }
    async onApplicationBootstrap() {
        try {
            const qr = this.connection.createQueryRunner();
            try {
                await qr.query(exports.riderLocationChannelColumnsSql);
            }
            finally {
                await qr.release();
            }
        }
        catch (e) {
            // eslint-disable-next-line no-console
            console.error('[RiderLocationChannelColumnsMigration] failed:', e === null || e === void 0 ? void 0 : e.message);
        }
    }
};
exports.RiderLocationChannelColumnsMigration = RiderLocationChannelColumnsMigration;
exports.RiderLocationChannelColumnsMigration = RiderLocationChannelColumnsMigration = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, typeorm_1.InjectConnection)()),
    __metadata("design:paramtypes", [typeorm_2.Connection])
], RiderLocationChannelColumnsMigration);
//# sourceMappingURL=rider-location-columns.js.map