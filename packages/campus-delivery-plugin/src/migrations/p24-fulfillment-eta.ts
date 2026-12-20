// P0 ETA（2026-12-09）：真实路况 + 商家出餐时间。
// - campus_fulfillment_config.prepMinutes：渠道级平均出餐时长（默认 15 分钟）
// - order.customFieldsAcceptedat：商家接单时间（手动/自动共用），用于计算剩余出餐时间
// 生产 synchronize=false，启动时幂等加列（IF NOT EXISTS，重复启动安全）。
import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { InjectConnection } from '@nestjs/typeorm';
import { Connection } from 'typeorm';

export const p24FulfillmentEtaSql = `
ALTER TABLE campus_fulfillment_config
  ADD COLUMN IF NOT EXISTS "prepMinutes" integer NOT NULL DEFAULT 15;
ALTER TABLE "order"
  ADD COLUMN IF NOT EXISTS "customFieldsAcceptedat" timestamptz;
`;

@Injectable()
export class P24FulfillmentEtaMigration implements OnApplicationBootstrap {
    constructor(@InjectConnection() private connection: Connection) {}

    async onApplicationBootstrap() {
        try {
            const qr = this.connection.createQueryRunner();
            try {
                for (const statement of p24FulfillmentEtaSql.split(';').map(s => s.trim()).filter(Boolean)) {
                    await qr.query(statement);
                }
            } finally {
                await qr.release();
            }
        } catch (e: any) {
            // eslint-disable-next-line no-console
            console.error('[P24FulfillmentEtaMigration] failed:', e?.message);
        }
    }
}
