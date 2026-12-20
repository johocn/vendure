import { OnApplicationBootstrap } from '@nestjs/common';
import { Connection } from 'typeorm';
export declare const p58RiderApplyChannelSql = "\nALTER TABLE customer ADD COLUMN IF NOT EXISTS \"customFieldsRiderapplychannelid\" integer;\nALTER TABLE customer ADD COLUMN IF NOT EXISTS \"customFieldsRiderapplychannelname\" character varying(255);\n";
export declare class P58RiderApplyChannelMigration implements OnApplicationBootstrap {
    private connection;
    constructor(connection: Connection);
    onApplicationBootstrap(): Promise<void>;
}
