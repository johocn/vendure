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
exports.P48MerchantStoreMigration = exports.p48MerchantStoreSql = void 0;
// p48（2026-11-25）：商户取货店铺坐标表（多商户）。
// 同一渠道（校园/店铺）可挂多个商户取货点，商品通过 Product.customFields.campusStoreId 归属店铺；
// 下单进入支付前把解析出的店铺坐标快照到订单（Order.customFields.storeId/storeName/storeAddress/
// storePhone/storeLat/storeLng），骑手导航优先读快照。
// 生产 synchronize=false，故这里幂等补表、补列，并把渠道兜底坐标回填为默认店铺（每渠道一条）。
const common_1 = require("@nestjs/common");
const typeorm_1 = require("@nestjs/typeorm");
const typeorm_2 = require("typeorm");
exports.p48MerchantStoreSql = `
CREATE TABLE IF NOT EXISTS campus_merchant_store (
  id SERIAL PRIMARY KEY,
  "createdAt" timestamptz DEFAULT now(),
  "updatedAt" timestamptz DEFAULT now(),
  "channelId" int NOT NULL,
  name varchar(64) NOT NULL,
  address varchar(255),
  phone varchar(32),
  lat double precision NOT NULL,
  lng double precision NOT NULL,
  "isDefault" boolean NOT NULL DEFAULT false,
  enabled boolean NOT NULL DEFAULT true);
CREATE INDEX IF NOT EXISTS "IDX_campus_merchant_store_channel" ON campus_merchant_store ("channelId");
CREATE UNIQUE INDEX IF NOT EXISTS "IDX_campus_merchant_store_default" ON campus_merchant_store ("channelId") WHERE "isDefault" = true;
ALTER TABLE product ADD COLUMN IF NOT EXISTS "customFieldsCampusstoreid" varchar(255);
ALTER TABLE "order" ADD COLUMN IF NOT EXISTS "customFieldsStoreid" varchar(255);
ALTER TABLE "order" ADD COLUMN IF NOT EXISTS "customFieldsStorename" varchar(255);
ALTER TABLE "order" ADD COLUMN IF NOT EXISTS "customFieldsStoreaddress" varchar(255);
ALTER TABLE "order" ADD COLUMN IF NOT EXISTS "customFieldsStorephone" varchar(255);
ALTER TABLE "order" ADD COLUMN IF NOT EXISTS "customFieldsStorelat" double precision;
ALTER TABLE "order" ADD COLUMN IF NOT EXISTS "customFieldsStorelng" double precision;
INSERT INTO campus_merchant_store ("channelId", name, address, phone, lat, lng, "isDefault", enabled, "createdAt", "updatedAt")
SELECT f."channelId",
       COALESCE(NULLIF(BTRIM(ch."customFieldsShopname"), ''), ch.code, '默认店铺'),
       f."storeAddress", f."storePhone", f."storeLat", f."storeLng", true, true, now(), now()
FROM campus_fulfillment_config f
JOIN channel ch ON ch.id = f."channelId"
WHERE f."storeLat" IS NOT NULL AND f."storeLng" IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM campus_merchant_store s WHERE s."channelId" = f."channelId");
-- 已建过无长度 varchar 的库（首批上线）对齐到实体声明的 255，避免启动期 schema diff 报 DROP/ADD 列
ALTER TABLE product ALTER COLUMN "customFieldsCampusstoreid" TYPE varchar(255);
ALTER TABLE "order" ALTER COLUMN "customFieldsStoreid" TYPE varchar(255);
ALTER TABLE "order" ALTER COLUMN "customFieldsStorename" TYPE varchar(255);
ALTER TABLE "order" ALTER COLUMN "customFieldsStoreaddress" TYPE varchar(255);
ALTER TABLE "order" ALTER COLUMN "customFieldsStorephone" TYPE varchar(255);
`;
let P48MerchantStoreMigration = class P48MerchantStoreMigration {
    constructor(connection) {
        this.connection = connection;
    }
    async onApplicationBootstrap() {
        var _a;
        try {
            const qr = this.connection.createQueryRunner();
            try {
                const statements = exports.p48MerchantStoreSql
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
            console.error('[P48MerchantStoreMigration] failed:', (_a = e === null || e === void 0 ? void 0 : e.message) !== null && _a !== void 0 ? _a : e);
        }
    }
};
exports.P48MerchantStoreMigration = P48MerchantStoreMigration;
exports.P48MerchantStoreMigration = P48MerchantStoreMigration = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, typeorm_1.InjectConnection)()),
    __metadata("design:paramtypes", [typeorm_2.Connection])
], P48MerchantStoreMigration);
//# sourceMappingURL=p48-merchant-store-coordinates.js.map