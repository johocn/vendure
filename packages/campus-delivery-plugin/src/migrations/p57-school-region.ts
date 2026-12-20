// p57（2026-12-20）：学校补省市区，用于 C 端地址页按「省+市+区」过滤学校，避免学校多时选择低效。
// 1) campus_school 补 province / city（单市）与 districts（覆盖区县，逗号分隔：大学可能横跨两个区）；
// 2) 历史学校保持 NULL：读取端在「没有任何学校命中当前地区」时才回退展示全部，避免选不到学校。
// 生产 synchronize=false，故这里幂等补列。
import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { InjectConnection } from '@nestjs/typeorm';
import { Connection } from 'typeorm';

export const p57SchoolRegionSql = `
ALTER TABLE campus_school ADD COLUMN IF NOT EXISTS province varchar(64);
ALTER TABLE campus_school ADD COLUMN IF NOT EXISTS city varchar(64);
ALTER TABLE campus_school ADD COLUMN IF NOT EXISTS districts varchar(255);
`;

@Injectable()
export class P57SchoolRegionMigration implements OnApplicationBootstrap {
    constructor(@InjectConnection() private connection: Connection) {}

    async onApplicationBootstrap() {
        try {
            const qr = this.connection.createQueryRunner();
            try {
                const statements = p57SchoolRegionSql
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
            console.error('[P57SchoolRegionMigration] failed:', e?.message ?? e);
        }
    }
}
