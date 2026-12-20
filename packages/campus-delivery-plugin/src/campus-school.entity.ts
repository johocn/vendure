import { Column, Entity } from 'typeorm';
import { DeepPartial, ID, VendureEntity } from '@vendure/core';

/**
 * 学校（外卖配送地址的最上层归属）：学校 → 校区（campus_zone）→ 楼栋（campus_building）。
 * 只有地址挂了学校（Address.customFields.schoolId）才允许按校区/楼栋改默认配送点并走 R1 两段接力；
 * 校外地址只填省市区 + 详细地址，单段直送（R3）。
 */
@Entity()
export class CampusSchool extends VendureEntity {
    [key: string]: any;
    @Column() name: string; // 如「长春科技学院」
    @Column('int') channelId: ID;
    @Column({ type: 'boolean', default: true }) enabled: boolean;
    @Column({ type: 'int', default: 0 }) sort: number;
    /** 省（如「吉林省」）：C 端地址选完省市区后按此过滤学校，避免学校多时逐个找 */
    @Column({ type: 'varchar', nullable: true }) province?: string | null;
    /** 市（如「长春市」）：跨市的学校不考虑，只按单市匹配 */
    @Column({ type: 'varchar', nullable: true }) city?: string | null;
    /** 覆盖的区/县（逗号分隔，如「双阳区,二道区」）：大学可横跨两区，命中任一即匹配；空=不限区 */
    @Column({ type: 'varchar', nullable: true }) districts?: string | null;
    constructor(input?: DeepPartial<CampusSchool>) {
        super(input);
    }
}
