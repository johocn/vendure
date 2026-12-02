// 确保 customer 表存在微信 OpenID 列（WechatAuthPlugin 启用后需要）
// 生产 DB_SYNC=0，插件新增 customFields 时列必须提前存在，否则登录会因缺列失败。
import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { InjectConnection } from '@nestjs/typeorm';
import { Connection, TableColumn } from 'typeorm';

@Injectable()
export class CustomerWechatColumnMigration implements OnApplicationBootstrap {
    constructor(@InjectConnection() private connection: Connection) {}

    async onApplicationBootstrap() {
        try {
            const queryRunner = this.connection.createQueryRunner();
            try {
                const ensure = async (name: string) => {
                    if (!(await queryRunner.hasColumn('customer', name))) {
                        await queryRunner.addColumn(
                            'customer',
                            new TableColumn({
                                name,
                                type: 'varchar(255)',
                                isNullable: true,
                            }),
                        );
                    }
                };
                await ensure('customFieldsWechatopenid');
                await ensure('customFieldsWechatminiopenid');
            } finally {
                await queryRunner.release();
            }
        } catch (e: any) {
            // 补列失败不阻塞启动，等待下次启动重试
            // eslint-disable-next-line no-console
            console.error('[CustomerWechatColumnMigration] failed to ensure columns:', e?.message);
        }
    }
}
