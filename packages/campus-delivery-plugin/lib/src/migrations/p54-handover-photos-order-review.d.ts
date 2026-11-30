import { OnApplicationBootstrap } from '@nestjs/common';
import { Connection } from 'typeorm';
export declare const p54HandoverPhotosOrderReviewSql = "\nALTER TABLE \"order\" ADD COLUMN IF NOT EXISTS \"customFieldsHandoverphotos\" text;\nCREATE TABLE IF NOT EXISTS \"campus_order_review\" (\n    \"id\" SERIAL PRIMARY KEY,\n    \"createdAt\" timestamptz NOT NULL DEFAULT now(),\n    \"updatedAt\" timestamptz NOT NULL DEFAULT now(),\n    \"channelId\" integer NOT NULL,\n    \"customerId\" integer NOT NULL,\n    \"orderId\" integer NOT NULL,\n    \"rating\" int NOT NULL,\n    \"tags\" text,\n    \"comment\" varchar(300)\n);\nCREATE UNIQUE INDEX IF NOT EXISTS \"uq_campus_order_review_order\" ON \"campus_order_review\" (\"orderId\");\nCREATE INDEX IF NOT EXISTS \"idx_campus_order_review_customer_created\" ON \"campus_order_review\" (\"customerId\", \"createdAt\");\n";
export declare class P54HandoverPhotosOrderReviewMigration implements OnApplicationBootstrap {
    private connection;
    constructor(connection: Connection);
    onApplicationBootstrap(): Promise<void>;
}
