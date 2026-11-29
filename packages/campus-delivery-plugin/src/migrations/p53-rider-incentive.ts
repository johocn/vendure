// p53（2026-11-26）：P3 配送体系升级 —— 骑手动态激励 + 外部快递 ETA。
// 1) campus_fulfillment_config.riderIncentive：高峰/预约兑现/冲单奖配置（simple-json → jsonb）
// 2) rider_earning.bonus / bonusNote：激励金额与命中原因（已计入 amount，仅展示/对账）
// 3) order.thirdPartyEtaMinutes / thirdPartyEtaAt：外部快递下单返回的预计送达时长与时刻，
//    用于第一段 ETA（leg1EtaAt）与预约窗口展示。
// Vendure 自定义字段物理列规则：customFields + 首字母大写 + 其余小写。生产 synchronize=false，这里幂等补列。
import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { InjectConnection } from '@nestjs/typeorm';
import { Connection } from 'typeorm';

export const p53RiderIncentiveSql = `
ALTER TABLE "campus_fulfillment_config" ADD COLUMN IF NOT EXISTS "riderIncentive" text;
ALTER TABLE "campus_fulfillment_config" ALTER COLUMN "riderIncentive" TYPE text USING "riderIncentive"::text;
ALTER TABLE "rider_earning" ADD COLUMN IF NOT EXISTS "bonus" int NOT NULL DEFAULT 0;
ALTER TABLE "rider_earning" ADD COLUMN IF NOT EXISTS "bonusNote" varchar(255);
ALTER TABLE "rider_earning" ALTER COLUMN "bonusNote" TYPE varchar(255);
ALTER TABLE "order" ADD COLUMN IF NOT EXISTS "customFieldsThirdpartyetaminutes" int;
ALTER TABLE "order" ADD COLUMN IF NOT EXISTS "customFieldsThirdpartyetaat" timestamptz;
`;

@Injectable()
export class P53RiderIncentiveMigration implements OnApplicationBootstrap {
    constructor(@InjectConnection() private connection: Connection) {}

    async onApplicationBootstrap() {
        try {
            const qr = this.connection.createQueryRunner();
            try {
                const statements = p53RiderIncentiveSql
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
            console.error('[P53RiderIncentiveMigration] failed:', e?.message ?? e);
        }
    }
}
