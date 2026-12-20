import { OnApplicationBootstrap } from '@nestjs/common';
import { Connection } from 'typeorm';
export declare const p55StandardAddressSql = "\nALTER TABLE address ADD COLUMN IF NOT EXISTS \"customFieldsDistrict\" varchar(255);\nALTER TABLE campus_building ADD COLUMN IF NOT EXISTS \"province\" varchar(255);\nALTER TABLE campus_building ADD COLUMN IF NOT EXISTS \"city\" varchar(255);\nALTER TABLE campus_building ADD COLUMN IF NOT EXISTS \"district\" varchar(255);\nALTER TABLE campus_building ADD COLUMN IF NOT EXISTS \"address\" varchar(255);\n";
export declare class P55StandardAddressMigration implements OnApplicationBootstrap {
    private connection;
    constructor(connection: Connection);
    onApplicationBootstrap(): Promise<void>;
}
