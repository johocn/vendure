// 骑手位置提醒（一次性订阅）引入两个 Channel customFields：
// riderLocationTemplateId / riderLocationFieldKeys。
// 生产 synchronize:false，缺列会让任何 Channel 查询直接报 column does not exist（服务启动即崩），
// 故必须先补物理列。列名规则：customFields + 首字母大写其余小写。
// 幂等（IF NOT EXISTS），随服务启动执行；生产上线前另已手工执行同一 DDL。
import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { InjectConnection } from '@nestjs/typeorm';
import { Connection } from 'typeorm';

export const riderLocationChannelColumnsSql = `
DO $$
BEGIN
  IF to_regclass('channel') IS NOT NULL THEN
    ALTER TABLE channel ADD COLUMN IF NOT EXISTS "customFieldsRiderlocationtemplateid" varchar(255);
    ALTER TABLE channel ADD COLUMN IF NOT EXISTS "customFieldsRiderlocationfieldkeys" varchar(255);
    ALTER TABLE channel ADD COLUMN IF NOT EXISTS "customFieldsRiderlocationurltemplate" varchar(255);
  END IF;
END $$;
`;

@Injectable()
export class RiderLocationChannelColumnsMigration implements OnApplicationBootstrap {
    constructor(@InjectConnection() private connection: Connection) {}

    async onApplicationBootstrap() {
        try {
            const qr = this.connection.createQueryRunner();
            try {
                await qr.query(riderLocationChannelColumnsSql);
            } finally {
                await qr.release();
            }
        } catch (e: any) {
            // eslint-disable-next-line no-console
            console.error('[RiderLocationChannelColumnsMigration] failed:', e?.message);
        }
    }
}
