import { Column, Entity } from 'typeorm';
import { DeepPartial, ID, VendureEntity } from '@vendure/core';

@Entity()
export class CampusBuilding extends VendureEntity {
    [key: string]: any;
    @Column() name: string; // 如「桂3栋」
    @Column({ nullable: true }) detail: string; // 单元/楼层提示
    /** 楼栋坐标（gcj02，与骑手上报坐标系一致）；历史数据可空，跟踪页降级只显示骑手 */
    @Column({ type: 'double precision', nullable: true }) lat: number;
    @Column({ type: 'double precision', nullable: true }) lng: number;
    @Column('int') zoneId: ID;
    @Column('int') channelId: ID;
    // 标准地址（与快递/外卖地址同构）：C 端选中楼栋时自动回填省/市/区与详细地址，可人工维护；历史数据可空
    @Column({ nullable: true }) province: string;
    @Column({ nullable: true }) city: string;
    @Column({ nullable: true }) district: string;
    @Column({ nullable: true }) address: string;
    constructor(input?: DeepPartial<CampusBuilding>) {
        super(input);
    }
}
