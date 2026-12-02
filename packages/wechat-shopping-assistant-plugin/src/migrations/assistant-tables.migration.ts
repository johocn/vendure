// 幂等创建购物助手三张表（生产 DB_SYNC=0 时实体不会自动建表）。
// 仿 cjk-plugin 迁移模式：OnApplicationBootstrap + CREATE TABLE IF NOT EXISTS，失败不阻塞启动。
import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { InjectConnection } from '@nestjs/typeorm';
import { Connection } from 'typeorm';

@Injectable()
export class AssistantTablesMigration implements OnApplicationBootstrap {
    constructor(@InjectConnection() private connection: Connection) {}

    async onApplicationBootstrap() {
        const runner = this.connection.createQueryRunner();
        try {
            await runner.query(`
                CREATE TABLE IF NOT EXISTS "wechat_processed_message" (
                    "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
                    "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
                    "dedupKey" character varying(128) NOT NULL,
                    "receivedAt" TIMESTAMP NOT NULL,
                    "id" SERIAL NOT NULL,
                    CONSTRAINT "PK_wechat_processed_message_id" PRIMARY KEY ("id")
                )
            `);
            await runner.query(`
                CREATE UNIQUE INDEX IF NOT EXISTS "IDX_wechat_processed_message_dedupKey"
                ON "wechat_processed_message" ("dedupKey")
            `);

            await runner.query(`
                CREATE TABLE IF NOT EXISTS "wechat_shopping_session" (
                    "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
                    "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
                    "openid" character varying(64) NOT NULL,
                    "channelId" character varying(64) NOT NULL,
                    "results" text NOT NULL,
                    "query" character varying(255),
                    "state" character varying(32),
                    "draft" text,
                    "expireAt" TIMESTAMP NOT NULL,
                    "id" SERIAL NOT NULL,
                    CONSTRAINT "PK_wechat_shopping_session_id" PRIMARY KEY ("id")
                )
            `);
            await runner.query(`
                CREATE UNIQUE INDEX IF NOT EXISTS "IDX_wechat_shopping_session_openid"
                ON "wechat_shopping_session" ("openid")
            `);

            await runner.query(`
                CREATE TABLE IF NOT EXISTS "wechat_support_ticket" (
                    "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
                    "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
                    "openid" character varying(64) NOT NULL,
                    "channelId" integer,
                    "customerId" integer,
                    "storeId" character varying(64),
                    "storeName" character varying(128),
                    "summary" character varying(500),
                    "content" text NOT NULL,
                    "status" character varying(16) NOT NULL DEFAULT 'open',
                    "reply" text,
                    "repliedAt" TIMESTAMP,
                    "id" SERIAL NOT NULL,
                    CONSTRAINT "PK_wechat_support_ticket_id" PRIMARY KEY ("id")
                )
            `);
            await runner.query(`
                CREATE INDEX IF NOT EXISTS "IDX_wechat_support_ticket_status_createdAt"
                ON "wechat_support_ticket" ("status", "createdAt")
            `);

            // eslint-disable-next-line no-console
            console.log('[AssistantTablesMigration] ensured wechat assistant tables');
        } catch (e: any) {
            // eslint-disable-next-line no-console
            console.error('[AssistantTablesMigration] failed to ensure tables:', e?.message);
        } finally {
            await runner.release();
        }
    }
}
