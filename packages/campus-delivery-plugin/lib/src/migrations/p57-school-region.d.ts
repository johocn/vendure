import { OnApplicationBootstrap } from '@nestjs/common';
import { Connection } from 'typeorm';
export declare const p57SchoolRegionSql = "\nALTER TABLE campus_school ADD COLUMN IF NOT EXISTS province varchar(64);\nALTER TABLE campus_school ADD COLUMN IF NOT EXISTS city varchar(64);\nALTER TABLE campus_school ADD COLUMN IF NOT EXISTS districts varchar(255);\n";
export declare class P57SchoolRegionMigration implements OnApplicationBootstrap {
    private connection;
    constructor(connection: Connection);
    onApplicationBootstrap(): Promise<void>;
}
