import { OnApplicationBootstrap } from '@nestjs/common';
import { Connection } from 'typeorm';
export declare const riderLocationChannelColumnsSql = "\nDO $$\nBEGIN\n  IF to_regclass('channel') IS NOT NULL THEN\n    ALTER TABLE channel ADD COLUMN IF NOT EXISTS \"customFieldsRiderlocationtemplateid\" varchar(255);\n    ALTER TABLE channel ADD COLUMN IF NOT EXISTS \"customFieldsRiderlocationfieldkeys\" varchar(255);\n    ALTER TABLE channel ADD COLUMN IF NOT EXISTS \"customFieldsRiderlocationurltemplate\" varchar(255);\n  END IF;\nEND $$;\n";
export declare class RiderLocationChannelColumnsMigration implements OnApplicationBootstrap {
    private connection;
    constructor(connection: Connection);
    onApplicationBootstrap(): Promise<void>;
}
