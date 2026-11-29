// p51（2026-11-26）：R1 接力升级 P1-6 交接取证落库。
// 订单新增：第二段取货拍照存证（pickupPhotos 为 string[] 自定义字段，物理列 simple-array → text）。
// Vendure 规则：customFields + 首字母大写 + 其余小写；生产 synchronize=false，这里幂等补列。
import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { InjectConnection } from '@nestjs/typeorm';
import { Connection } from 'typeorm';

export const p51HandoverEvidenceSql = `
ALTER TABLE "order" ADD COLUMN IF NOT EXISTS "customFieldsPickupphotos" text;
ALTER TABLE "order" ADD COLUMN IF NOT EXISTS "customFieldsPickupphotoat" timestamptz;
`;

@Injectable()
export class P51HandoverEvidenceMigration implements OnApplicationBootstrap {
    constructor(@InjectConnection() private connection: Connection) {}

    async onApplicationBootstrap() {
        try {
            const qr = this.connection.createQueryRunner();
            try {
                const statements = p51HandoverEvidenceSql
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
            console.error('[P51HandoverEvidenceMigration] failed:', e?.message ?? e);
        }
    }
}
