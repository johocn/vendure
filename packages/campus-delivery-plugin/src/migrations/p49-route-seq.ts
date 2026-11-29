// p49（2026-11-25）：多单路线顺序落库。
// 订单新增 customFields pickupsSeq/dropoffSeq 的物理列（Vendure 规则：customFields + 首字母大写其余小写），
// 由路线规划回写，骑手任务列表按该序号排序；无路线/未规划时保持 NULL 并回退下单时间倒序。
// 生产 synchronize=false，这里幂等补列，保证首次查询前列已存在。
import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { InjectConnection } from '@nestjs/typeorm';
import { Connection } from 'typeorm';

export const p49RouteSeqSql = `
ALTER TABLE "order" ADD COLUMN IF NOT EXISTS "customFieldsPickupseq" int;
ALTER TABLE "order" ADD COLUMN IF NOT EXISTS "customFieldsDropoffseq" int;
`;

@Injectable()
export class P49RouteSeqMigration implements OnApplicationBootstrap {
    constructor(@InjectConnection() private connection: Connection) {}

    async onApplicationBootstrap() {
        try {
            const qr = this.connection.createQueryRunner();
            try {
                const statements = p49RouteSeqSql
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
            console.error('[P49RouteSeqMigration] failed:', e?.message ?? e);
        }
    }
}
