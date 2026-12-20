import { OnApplicationBootstrap } from '@nestjs/common';
import { Connection } from 'typeorm';
export declare const p56SchoolHierarchySql = "\nCREATE TABLE IF NOT EXISTS campus_school (\n  id SERIAL PRIMARY KEY, \"createdAt\" timestamptz DEFAULT now(), \"updatedAt\" timestamptz DEFAULT now(),\n  name varchar(255) NOT NULL, \"channelId\" int NOT NULL,\n  enabled boolean NOT NULL DEFAULT true, sort int NOT NULL DEFAULT 0);\nCREATE INDEX IF NOT EXISTS idx_campus_school_channel ON campus_school (\"channelId\");\nALTER TABLE campus_zone ADD COLUMN IF NOT EXISTS \"schoolId\" int;\n-- Vendure \u81EA\u5B9A\u4E49\u5B57\u6BB5\u5217\u540D\u89C4\u5219\uFF1AcustomFields + \u5B57\u6BB5\u540D\u9996\u5B57\u6BCD\u5927\u5199\u3001\u5176\u4F59\u5168\u90E8\u5C0F\u5199\uFF08schoolId \u2192 customFieldsSchoolid\uFF09\nALTER TABLE address ADD COLUMN IF NOT EXISTS \"customFieldsSchoolid\" varchar(255);\n-- \u517C\u5BB9\u65E9\u671F\u8BEF\u5EFA\u7684\u9A7C\u5CF0\u5217\uFF08\u65E0\u4EE3\u7801\u5F15\u7528\uFF0C\u76F4\u63A5\u6E05\u7406\uFF09\nALTER TABLE address DROP COLUMN IF EXISTS \"customFieldsSchoolId\";\n";
export declare class P56SchoolHierarchyMigration implements OnApplicationBootstrap {
    private connection;
    constructor(connection: Connection);
    onApplicationBootstrap(): Promise<void>;
}
