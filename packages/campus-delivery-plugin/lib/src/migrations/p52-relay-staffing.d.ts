import { OnApplicationBootstrap } from '@nestjs/common';
import { Connection } from 'typeorm';
export declare const p52RelayStaffingSql = "\nALTER TABLE \"customer\" ADD COLUMN IF NOT EXISTS \"customFieldsRiderstationpoint\" varchar(255);\nALTER TABLE \"customer\" ALTER COLUMN \"customFieldsRiderstationpoint\" TYPE varchar(255);\n";
export declare class P52RelayStaffingMigration implements OnApplicationBootstrap {
    private connection;
    constructor(connection: Connection);
    onApplicationBootstrap(): Promise<void>;
}
