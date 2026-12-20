import { DeepPartial, ID, VendureEntity } from '@vendure/core';
export declare class CampusZone extends VendureEntity {
    [key: string]: any;
    name: string;
    fee: number;
    channelId: ID;
    /** 所属学校（campus_school.id）；校区=分区，历史分区可为空（未挂学校的走校外单段直送） */
    schoolId: ID;
    constructor(input?: DeepPartial<CampusZone>);
}
