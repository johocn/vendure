// import type：生产由 node22 strip-types 直接加载 .ts（无 ts-node），值导入的具名类型在运行时不存在会导致 ESM 加载崩溃
import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 一次性订阅消息授权记录表。
 * 生产 DB_SYNC=0，实体不会自动建表；本迁移可重复执行（IF NOT EXISTS）。
 */
export class CreateWechatSubscribeScene1796218000000 implements MigrationInterface {
    public async up(queryRunner: QueryRunner): Promise<any> {
        await queryRunner.query(
            `CREATE TABLE IF NOT EXISTS "wechat_subscribe_scene" (` +
                `"createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), ` +
                `"updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), ` +
                `"customerId" integer NOT NULL, ` +
                `"scene" integer NOT NULL, ` +
                `"reserved" character varying NOT NULL, ` +
                `"templateId" character varying NOT NULL, ` +
                `"openid" character varying, ` +
                `"status" character varying NOT NULL DEFAULT 'pending', ` +
                `"action" character varying, ` +
                `"authorizedAt" TIMESTAMP WITH TIME ZONE, ` +
                `"usedAt" TIMESTAMP WITH TIME ZONE, ` +
                `"errorMsg" text, ` +
                `"channelId" integer NOT NULL, ` +
                `"id" SERIAL NOT NULL, ` +
                `CONSTRAINT "PK_wechat_subscribe_scene" PRIMARY KEY ("id")` +
                `)`,
            undefined,
        );
        await queryRunner.query(
            `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_wechat_subscribe_scene_reserved" ON "wechat_subscribe_scene" ("reserved")`,
            undefined,
        );
        await queryRunner.query(
            `CREATE INDEX IF NOT EXISTS "idx_wechat_subscribe_scene_customer_status" ON "wechat_subscribe_scene" ("customerId", "status")`,
            undefined,
        );
        await queryRunner.query(
            `CREATE INDEX IF NOT EXISTS "idx_wechat_subscribe_scene_channel_status" ON "wechat_subscribe_scene" ("channelId", "status")`,
            undefined,
        );
    }

    public async down(queryRunner: QueryRunner): Promise<any> {
        await queryRunner.query(`DROP INDEX IF EXISTS "idx_wechat_subscribe_scene_channel_status"`, undefined);
        await queryRunner.query(`DROP INDEX IF EXISTS "idx_wechat_subscribe_scene_customer_status"`, undefined);
        await queryRunner.query(`DROP INDEX IF EXISTS "UQ_wechat_subscribe_scene_reserved"`, undefined);
        await queryRunner.query(`DROP TABLE IF EXISTS "wechat_subscribe_scene"`, undefined);
    }
}
