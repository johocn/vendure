import { OnApplicationBootstrap } from '@nestjs/common';
import { Connection } from 'typeorm';
export declare const p59RiderCertsInsuranceSql = "\nALTER TABLE customer ADD COLUMN IF NOT EXISTS \"customFieldsRiderstudentcardimg\" character varying(255);\nALTER TABLE customer ADD COLUMN IF NOT EXISTS \"customFieldsRiderroles\" character varying(255);\nALTER TABLE customer ADD COLUMN IF NOT EXISTS \"customFieldsRiderhasinsurance\" boolean;\n-- \u4E0E Vendure \u5B9E\u4F53\u9ED8\u8BA4\u5B9A\u4E49\u5BF9\u9F50\uFF08string \u2192 varchar(255)\u3001boolean \u65E0\u9ED8\u8BA4\u503C\uFF09\uFF0C\u907F\u514D\u6BCF\u6B21\u542F\u52A8\u62A5\u7ED3\u6784\u6F02\u79FB\nALTER TABLE customer ALTER COLUMN \"customFieldsRiderstudentcardimg\" TYPE character varying(255);\nALTER TABLE customer ALTER COLUMN \"customFieldsRiderroles\" TYPE character varying(255);\nALTER TABLE customer ALTER COLUMN \"customFieldsRiderhasinsurance\" DROP DEFAULT;\n";
export declare class P59RiderCertsInsuranceMigration implements OnApplicationBootstrap {
    private connection;
    constructor(connection: Connection);
    onApplicationBootstrap(): Promise<void>;
}
