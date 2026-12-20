// p56（2026-12-19）：学校层级落地。
// 1) 新建 campus_school（学校：学校 → 校区(campus_zone) → 楼栋(campus_building)）；
// 2) campus_zone 补 schoolId（校区归属学校）；
// 3) Address 补 customFieldsSchoolId（地址挂了学校才算校内地址，才允许按校区/楼栋改默认配送点并走 R1）。
// 生产 synchronize=false，故这里幂等补表/补列；历史数据保持 NULL，读取端降级为校外地址（单段直送）。
import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { InjectConnection } from '@nestjs/typeorm';
import { Connection } from 'typeorm';

export const p56SchoolHierarchySql = `
CREATE TABLE IF NOT EXISTS campus_school (
  id SERIAL PRIMARY KEY, "createdAt" timestamptz DEFAULT now(), "updatedAt" timestamptz DEFAULT now(),
  name varchar(255) NOT NULL, "channelId" int NOT NULL,
  enabled boolean NOT NULL DEFAULT true, sort int NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS idx_campus_school_channel ON campus_school ("channelId");
ALTER TABLE campus_zone ADD COLUMN IF NOT EXISTS "schoolId" int;
-- Vendure 自定义字段列名规则：customFields + 字段名首字母大写、其余全部小写（schoolId → customFieldsSchoolid）
ALTER TABLE address ADD COLUMN IF NOT EXISTS "customFieldsSchoolid" varchar(255);
-- 兼容早期误建的驼峰列（无代码引用，直接清理）
ALTER TABLE address DROP COLUMN IF EXISTS "customFieldsSchoolId";
`;

@Injectable()
export class P56SchoolHierarchyMigration implements OnApplicationBootstrap {
    constructor(@InjectConnection() private connection: Connection) {}

    async onApplicationBootstrap() {
        try {
            const qr = this.connection.createQueryRunner();
            try {
                const statements = p56SchoolHierarchySql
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
            console.error('[P56SchoolHierarchyMigration] failed:', e?.message ?? e);
        }
    }
}
