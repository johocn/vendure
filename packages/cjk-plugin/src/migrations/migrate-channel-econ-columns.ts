// 幂等补齐渠道经济字段列；Vendure 列名规则：customFields + 首字母大写、其余小写
import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { InjectConnection } from '@nestjs/typeorm';
import { Connection, TableColumn } from 'typeorm';

const COLUMNS = [
    'customFieldsDeliveryfee',
    'customFieldsFreeshippingthreshold',
    'customFieldsServiceradiusmeters',
    'customFieldsMonthlysales',
];

@Injectable()
export class ChannelEconColumnMigration implements OnApplicationBootstrap {
    constructor(@InjectConnection() private connection: Connection) {}

    async onApplicationBootstrap() {
        try {
            const tableName = this.connection.getMetadata('Channel').tableName;
            const queryRunner = this.connection.createQueryRunner();
            try {
                for (const name of COLUMNS) {
                    if (!(await queryRunner.hasColumn(tableName, name))) {
                        await queryRunner.addColumn(
                            tableName,
                            new TableColumn({ name, type: 'int', isNullable: true }),
                        );
                        // eslint-disable-next-line no-console
                        console.log('[ChannelEconColumnMigration] added', name);
                    }
                }
            } finally {
                await queryRunner.release();
            }
        } catch (e: any) {
            // eslint-disable-next-line no-console
            console.error('[ChannelEconColumnMigration] failed:', e?.message);
        }
    }
}
