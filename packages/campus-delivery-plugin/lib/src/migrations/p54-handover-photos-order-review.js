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
exports.P54HandoverPhotosOrderReviewMigration = exports.p54HandoverPhotosOrderReviewSql = void 0;
// p54（2026-11-26）：商家交接证据 + 订单级评价。
// 1) order.handoverPhotos：第一段（商家/自营）送达校园交接点/直送学生的拍照存证
//    （string[] 自定义字段，物理列 simple-array → text）。
// 2) campus_order_review：订单级评价（一单一评），含店铺评分与标签；
//    骑手评分仍沿用 campus_rider_review（campusRateRider），避免两套口径。
// Vendure 自定义字段物理列规则：customFields + 首字母大写 + 其余小写。生产 synchronize=false，这里幂等补列。
const common_1 = require("@nestjs/common");
const typeorm_1 = require("@nestjs/typeorm");
const typeorm_2 = require("typeorm");
exports.p54HandoverPhotosOrderReviewSql = `
ALTER TABLE "order" ADD COLUMN IF NOT EXISTS "customFieldsHandoverphotos" text;
CREATE TABLE IF NOT EXISTS "campus_order_review" (
    "id" SERIAL PRIMARY KEY,
    "createdAt" timestamptz NOT NULL DEFAULT now(),
    "updatedAt" timestamptz NOT NULL DEFAULT now(),
    "channelId" integer NOT NULL,
    "customerId" integer NOT NULL,
    "orderId" integer NOT NULL,
    "rating" int NOT NULL,
    "tags" text,
    "comment" varchar(300)
);
CREATE UNIQUE INDEX IF NOT EXISTS "uq_campus_order_review_order" ON "campus_order_review" ("orderId");
CREATE INDEX IF NOT EXISTS "idx_campus_order_review_customer_created" ON "campus_order_review" ("customerId", "createdAt");
`;
let P54HandoverPhotosOrderReviewMigration = class P54HandoverPhotosOrderReviewMigration {
    constructor(connection) {
        this.connection = connection;
    }
    async onApplicationBootstrap() {
        var _a;
        try {
            const qr = this.connection.createQueryRunner();
            try {
                const statements = exports.p54HandoverPhotosOrderReviewSql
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
            console.error('[P54HandoverPhotosOrderReviewMigration] failed:', (_a = e === null || e === void 0 ? void 0 : e.message) !== null && _a !== void 0 ? _a : e);
        }
    }
};
exports.P54HandoverPhotosOrderReviewMigration = P54HandoverPhotosOrderReviewMigration;
exports.P54HandoverPhotosOrderReviewMigration = P54HandoverPhotosOrderReviewMigration = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, typeorm_1.InjectConnection)()),
    __metadata("design:paramtypes", [typeorm_2.Connection])
], P54HandoverPhotosOrderReviewMigration);
//# sourceMappingURL=p54-handover-photos-order-review.js.map