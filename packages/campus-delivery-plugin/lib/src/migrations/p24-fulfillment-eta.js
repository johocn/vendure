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
exports.P24FulfillmentEtaMigration = exports.p24FulfillmentEtaSql = void 0;
// P0 ETA（2026-12-09）：真实路况 + 商家出餐时间。
// - campus_fulfillment_config.prepMinutes：渠道级平均出餐时长（默认 15 分钟）
// - order.customFieldsAcceptedat：商家接单时间（手动/自动共用），用于计算剩余出餐时间
// 生产 synchronize=false，启动时幂等加列（IF NOT EXISTS，重复启动安全）。
const common_1 = require("@nestjs/common");
const typeorm_1 = require("@nestjs/typeorm");
const typeorm_2 = require("typeorm");
exports.p24FulfillmentEtaSql = `
ALTER TABLE campus_fulfillment_config
  ADD COLUMN IF NOT EXISTS "prepMinutes" integer NOT NULL DEFAULT 15;
ALTER TABLE "order"
  ADD COLUMN IF NOT EXISTS "customFieldsAcceptedat" timestamptz;
`;
let P24FulfillmentEtaMigration = class P24FulfillmentEtaMigration {
    constructor(connection) {
        this.connection = connection;
    }
    async onApplicationBootstrap() {
        try {
            const qr = this.connection.createQueryRunner();
            try {
                for (const statement of exports.p24FulfillmentEtaSql.split(';').map(s => s.trim()).filter(Boolean)) {
                    await qr.query(statement);
                }
            }
            finally {
                await qr.release();
            }
        }
        catch (e) {
            // eslint-disable-next-line no-console
            console.error('[P24FulfillmentEtaMigration] failed:', e === null || e === void 0 ? void 0 : e.message);
        }
    }
};
exports.P24FulfillmentEtaMigration = P24FulfillmentEtaMigration;
exports.P24FulfillmentEtaMigration = P24FulfillmentEtaMigration = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, typeorm_1.InjectConnection)()),
    __metadata("design:paramtypes", [typeorm_2.Connection])
], P24FulfillmentEtaMigration);
//# sourceMappingURL=p24-fulfillment-eta.js.map