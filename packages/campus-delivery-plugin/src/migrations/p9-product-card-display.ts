// 商品卡展示（2026-12-27）：划线价 + 商品标签。
// 生产 synchronize: false，启动幂等补列（IF NOT EXISTS，重复启动安全）；生产部署前亦会先执行同样 SQL。
import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { InjectConnection } from '@nestjs/typeorm';
import { Connection } from 'typeorm';

export const p9ProductCardDisplaySql = `
ALTER TABLE product ADD COLUMN IF NOT EXISTS "customFieldsWaimaioriginalprice" int;
ALTER TABLE product ADD COLUMN IF NOT EXISTS "customFieldsWaimaiproducttags" varchar(255);
`;

@Injectable()
export class P9ProductCardDisplayMigration implements OnApplicationBootstrap {
    constructor(@InjectConnection() private connection: Connection) {}

    async onApplicationBootstrap() {
        try {
            const qr = this.connection.createQueryRunner();
            try {
                for (const statement of p9ProductCardDisplaySql.split(';').map(s => s.trim()).filter(Boolean)) {
                    await qr.query(statement);
                }
            } finally {
                await qr.release();
            }
        } catch (e: any) {
            // eslint-disable-next-line no-console
            console.error('[P9ProductCardDisplayMigration] failed:', e?.message);
        }
    }
}
