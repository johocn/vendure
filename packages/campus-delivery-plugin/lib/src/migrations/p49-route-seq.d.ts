import { OnApplicationBootstrap } from '@nestjs/common';
import { Connection } from 'typeorm';
export declare const p49RouteSeqSql = "\nALTER TABLE \"order\" ADD COLUMN IF NOT EXISTS \"customFieldsPickupseq\" int;\nALTER TABLE \"order\" ADD COLUMN IF NOT EXISTS \"customFieldsDropoffseq\" int;\n";
export declare class P49RouteSeqMigration implements OnApplicationBootstrap {
    private connection;
    constructor(connection: Connection);
    onApplicationBootstrap(): Promise<void>;
}
