import { OnApplicationBootstrap } from '@nestjs/common';
import { Connection } from 'typeorm';
export declare const p51HandoverEvidenceSql = "\nALTER TABLE \"order\" ADD COLUMN IF NOT EXISTS \"customFieldsPickupphotos\" text;\nALTER TABLE \"order\" ADD COLUMN IF NOT EXISTS \"customFieldsPickupphotoat\" timestamptz;\n";
export declare class P51HandoverEvidenceMigration implements OnApplicationBootstrap {
    private connection;
    constructor(connection: Connection);
    onApplicationBootstrap(): Promise<void>;
}
