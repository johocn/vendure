// p59（2026-12-20）：骑手入驻三证 + 角色 + 保险布尔。
// 1) riderStudentCardImg：学生证照片（与身份证/健康证照片「至少一张」）；
// 2) riderRoles：后台可选角色（CSV）：owned=邻达帮骑手、campus=拾光传信者，可多选；
// 3) riderHasInsurance：「是否有保险」布尔（与保险单号/到期日相互独立）。
// 生产 synchronize=false，故这里幂等补列；失败不阻塞启动，下次启动重试。
import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { InjectConnection } from '@nestjs/typeorm';
import { Connection } from 'typeorm';

export const p59RiderCertsInsuranceSql = `
ALTER TABLE customer ADD COLUMN IF NOT EXISTS "customFieldsRiderstudentcardimg" character varying(255);
ALTER TABLE customer ADD COLUMN IF NOT EXISTS "customFieldsRiderroles" character varying(255);
ALTER TABLE customer ADD COLUMN IF NOT EXISTS "customFieldsRiderhasinsurance" boolean;
-- 与 Vendure 实体默认定义对齐（string → varchar(255)、boolean 无默认值），避免每次启动报结构漂移
ALTER TABLE customer ALTER COLUMN "customFieldsRiderstudentcardimg" TYPE character varying(255);
ALTER TABLE customer ALTER COLUMN "customFieldsRiderroles" TYPE character varying(255);
ALTER TABLE customer ALTER COLUMN "customFieldsRiderhasinsurance" DROP DEFAULT;
`;

@Injectable()
export class P59RiderCertsInsuranceMigration implements OnApplicationBootstrap {
    constructor(@InjectConnection() private connection: Connection) {}

    async onApplicationBootstrap() {
        try {
            const qr = this.connection.createQueryRunner();
            try {
                const statements = p59RiderCertsInsuranceSql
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
            console.error('[P59RiderCertsInsuranceMigration] failed:', e?.message ?? e);
        }
    }
}
