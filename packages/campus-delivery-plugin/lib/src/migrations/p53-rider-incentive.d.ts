import { OnApplicationBootstrap } from '@nestjs/common';
import { Connection } from 'typeorm';
export declare const p53RiderIncentiveSql = "\nALTER TABLE \"campus_fulfillment_config\" ADD COLUMN IF NOT EXISTS \"riderIncentive\" text;\nALTER TABLE \"campus_fulfillment_config\" ALTER COLUMN \"riderIncentive\" TYPE text USING \"riderIncentive\"::text;\nALTER TABLE \"rider_earning\" ADD COLUMN IF NOT EXISTS \"bonus\" int NOT NULL DEFAULT 0;\nALTER TABLE \"rider_earning\" ADD COLUMN IF NOT EXISTS \"bonusNote\" varchar(255);\nALTER TABLE \"rider_earning\" ALTER COLUMN \"bonusNote\" TYPE varchar(255);\nALTER TABLE \"order\" ADD COLUMN IF NOT EXISTS \"customFieldsThirdpartyetaminutes\" int;\nALTER TABLE \"order\" ADD COLUMN IF NOT EXISTS \"customFieldsThirdpartyetaat\" timestamptz;\n";
export declare class P53RiderIncentiveMigration implements OnApplicationBootstrap {
    private connection;
    constructor(connection: Connection);
    onApplicationBootstrap(): Promise<void>;
}
