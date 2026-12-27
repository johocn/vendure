// 结构化满减规则：店铺级阶梯满减 [{thresholdFen:分, discountFen:分}]。
// 生产 synchronize: false，启动幂等补列（IF NOT EXISTS，重复启动安全）。
import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { InjectConnection } from '@nestjs/typeorm';
import { Connection } from 'typeorm';

export const p9P8PromoRulesSql = `
ALTER TABLE campus_fulfillment_config ADD COLUMN IF NOT EXISTS "promoRules" jsonb;
`;

@Injectable()
export class P9P8PromoRulesMigration implements OnApplicationBootstrap {
    constructor(@InjectConnection() private connection: Connection) {}

    async onApplicationBootstrap() {
        try {
            const qr = this.connection.createQueryRunner();
            try {
                for (const statement of p9P8PromoRulesSql.split(';').map(s => s.trim()).filter(Boolean)) {
                    await qr.query(statement);
                }
            } finally {
                await qr.release();
            }
        } catch (e: any) {
            // eslint-disable-next-line no-console
            console.error('[P9P8PromoRulesMigration] failed:', e?.message);
        }
    }
}
