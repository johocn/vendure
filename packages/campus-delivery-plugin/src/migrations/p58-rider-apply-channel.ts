// p58（2026-12-20）：骑手审核平台化（方案 A）。
// 1) customer 增「申请来源店铺」两列，平台跨渠道审核时展示/追溯骑手从哪家店提交；
// 2) 历史申请没有该信息，保持 NULL（前端显示 —），不影响审核。
// 生产 synchronize=false，故这里幂等补列。
import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { InjectConnection } from '@nestjs/typeorm';
import { Connection } from 'typeorm';

export const p58RiderApplyChannelSql = `
ALTER TABLE customer ADD COLUMN IF NOT EXISTS "customFieldsRiderapplychannelid" integer;
ALTER TABLE customer ADD COLUMN IF NOT EXISTS "customFieldsRiderapplychannelname" character varying(255);
`;

@Injectable()
export class P58RiderApplyChannelMigration implements OnApplicationBootstrap {
    constructor(@InjectConnection() private connection: Connection) {}

    async onApplicationBootstrap() {
        try {
            const qr = this.connection.createQueryRunner();
            try {
                const statements = p58RiderApplyChannelSql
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
            // 不阻塞启动，下次启动重试（与其它启动迁移一致）
            // eslint-disable-next-line no-console
            console.error('[P58RiderApplyChannelMigration] failed:', e?.message ?? e);
        }
    }
}
