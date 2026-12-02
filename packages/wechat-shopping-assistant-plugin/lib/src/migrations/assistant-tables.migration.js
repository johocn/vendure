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
exports.AssistantTablesMigration = void 0;
// 幂等创建购物助手三张表（生产 DB_SYNC=0 时实体不会自动建表）。
// 仿 cjk-plugin 迁移模式：OnApplicationBootstrap + CREATE TABLE IF NOT EXISTS，失败不阻塞启动。
const common_1 = require("@nestjs/common");
const typeorm_1 = require("@nestjs/typeorm");
const typeorm_2 = require("typeorm");
let AssistantTablesMigration = class AssistantTablesMigration {
    constructor(connection) {
        this.connection = connection;
    }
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
        }
        catch (e) {
            // eslint-disable-next-line no-console
            console.error('[AssistantTablesMigration] failed to ensure tables:', e === null || e === void 0 ? void 0 : e.message);
        }
        finally {
            await runner.release();
        }
    }
};
exports.AssistantTablesMigration = AssistantTablesMigration;
exports.AssistantTablesMigration = AssistantTablesMigration = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, typeorm_1.InjectConnection)()),
    __metadata("design:paramtypes", [typeorm_2.Connection])
], AssistantTablesMigration);
//# sourceMappingURL=assistant-tables.migration.js.map