// p55（2026-12-19）：收货地址与快递/外卖标准地址对齐。
// 1) Address 补 district（Vendure 原生只有 province/city/streetLine1/streetLine2，缺区县）；
// 2) campus_building 补标准地址（省/市/区/详细地址），供 C 端「选楼栋自动回填省市区」。
// 生产 synchronize=false，故这里幂等补列；历史数据保持 NULL，读取端做降级。
import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { InjectConnection } from '@nestjs/typeorm';
import { Connection } from 'typeorm';

export const p55StandardAddressSql = `
ALTER TABLE address ADD COLUMN IF NOT EXISTS "customFieldsDistrict" varchar(255);
ALTER TABLE campus_building ADD COLUMN IF NOT EXISTS "province" varchar(255);
ALTER TABLE campus_building ADD COLUMN IF NOT EXISTS "city" varchar(255);
ALTER TABLE campus_building ADD COLUMN IF NOT EXISTS "district" varchar(255);
ALTER TABLE campus_building ADD COLUMN IF NOT EXISTS "address" varchar(255);
`;

@Injectable()
export class P55StandardAddressMigration implements OnApplicationBootstrap {
    constructor(@InjectConnection() private connection: Connection) {}

    async onApplicationBootstrap() {
        try {
            const qr = this.connection.createQueryRunner();
            try {
                const statements = p55StandardAddressSql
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
            console.error('[P55StandardAddressMigration] failed:', e?.message ?? e);
        }
    }
}
