import { Column, Entity } from 'typeorm';
import { DeepPartial, ID, VendureEntity } from '@vendure/core';

@Entity()
export class CampusZone extends VendureEntity {
    [key: string]: any;
    @Column() name: string; // 如「A 区」
    @Column({ type: 'int' }) fee: number; // 该区配送费（分）
    @Column('int') channelId: ID;
    /** 所属学校（campus_school.id）；校区=分区，历史分区可为空（未挂学校的走校外单段直送） */
    @Column({ type: 'int', nullable: true }) schoolId: ID;
    constructor(input?: DeepPartial<CampusZone>) {
        super(input);
    }
}
