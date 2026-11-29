// p54（2026-11-26）：商家交接证据 + 订单级评价。
// 1) order.handoverPhotos：第一段（商家/自营）送达校园交接点/直送学生的拍照存证
//    （string[] 自定义字段，物理列 simple-array → text）。
// 2) campus_order_review：订单级评价（一单一评），含店铺评分与标签；
//    骑手评分仍沿用 campus_rider_review（campusRateRider），避免两套口径。
// Vendure 自定义字段物理列规则：customFields + 首字母大写 + 其余小写。生产 synchronize=false，这里幂等补列。
import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { InjectConnection } from '@nestjs/typeorm';
import { Connection } from 'typeorm';

export const p54HandoverPhotosOrderReviewSql = `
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

@Injectable()
export class P54HandoverPhotosOrderReviewMigration implements OnApplicationBootstrap {
    constructor(@InjectConnection() private connection: Connection) {}

    async onApplicationBootstrap() {
        try {
            const qr = this.connection.createQueryRunner();
            try {
                const statements = p54HandoverPhotosOrderReviewSql
                    .split(';')
                    .map(s => s.trim())
                    .filter(Boolean);
                for (const statement of statements) {
                    await qr.query(statement);
                }
            } finally {
                await qr.release();
            }
        } catch (e: any) {
            // 不阻塞启动，等待下次启动重试（与其它启动迁移一致）
            // eslint-disable-next-line no-console
            console.error('[P54HandoverPhotosOrderReviewMigration] failed:', e?.message ?? e);
        }
    }
}
