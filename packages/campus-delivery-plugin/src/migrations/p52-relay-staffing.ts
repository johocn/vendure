// p52（2026-11-26）：R1 接力升级 P2-4 驻点排班。
// Customer 新增：驻点骑手标签（交接点名称），用于排班缺口统计与调度驻点匹配；空=机动骑手。
// Vendure 规则：customFields + 首字母大写 + 其余小写；生产 synchronize=false，这里幂等补列。
import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { InjectConnection } from '@nestjs/typeorm';
import { Connection } from 'typeorm';

export const p52RelayStaffingSql = `
ALTER TABLE "customer" ADD COLUMN IF NOT EXISTS "customFieldsRiderstationpoint" varchar(255);
ALTER TABLE "customer" ALTER COLUMN "customFieldsRiderstationpoint" TYPE varchar(255);
`;

@Injectable()
export class P52RelayStaffingMigration implements OnApplicationBootstrap {
    constructor(@InjectConnection() private connection: Connection) {}

    async onApplicationBootstrap() {
        try {
            const qr = this.connection.createQueryRunner();
            try {
                const statements = p52RelayStaffingSql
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
            console.error('[P52RelayStaffingMigration] failed:', e?.message ?? e);
        }
    }
}
