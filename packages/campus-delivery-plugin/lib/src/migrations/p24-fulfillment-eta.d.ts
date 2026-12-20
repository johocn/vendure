import { OnApplicationBootstrap } from '@nestjs/common';
import { Connection } from 'typeorm';
export declare const p24FulfillmentEtaSql = "\nALTER TABLE campus_fulfillment_config\n  ADD COLUMN IF NOT EXISTS \"prepMinutes\" integer NOT NULL DEFAULT 15;\nALTER TABLE \"order\"\n  ADD COLUMN IF NOT EXISTS \"customFieldsAcceptedat\" timestamptz;\n";
export declare class P24FulfillmentEtaMigration implements OnApplicationBootstrap {
    private connection;
    constructor(connection: Connection);
    onApplicationBootstrap(): Promise<void>;
}
