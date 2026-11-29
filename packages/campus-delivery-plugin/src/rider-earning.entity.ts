import { Column, Entity, Index } from 'typeorm';
import { DeepPartial, ID, VendureEntity } from '@vendure/core';

@Entity()
@Index('idx_campus_rider_earning_channel_created', ['channelId', 'createdAt'])
@Index('idx_campus_rider_earning_rider_created', ['riderCustomerId', 'createdAt'])
export class RiderEarning extends VendureEntity {
    [key: string]: any;
    @Column('int') orderId: ID;
    @Column('int') riderCustomerId: ID;
    @Column({ type: 'int' }) amount: number; // 分成（分，含小费与激励，见 RiderTaskService.calcEarning）
    @Column({ type: 'int', default: 0 }) tip: number; // 其中小费（分，仅展示，不额外叠加）
    /** 其中动态激励（P3-1，分；已计入 amount，仅展示/对账） */
    @Column({ type: 'int', default: 0 }) bonus: number;
    /** 激励命中原因（高峰/预约兑现/冲单奖），null=无激励 */
    @Column({ type: 'varchar', length: 255, nullable: true }) bonusNote: string | null;
    @Column({ default: 'credited' }) status: string;
    @Column('int') channelId: ID;
    constructor(input?: DeepPartial<RiderEarning>) {
        super(input);
    }
}
