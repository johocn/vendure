import { DeepPartial, ID, VendureEntity } from '@vendure/core';
export declare class RiderEarning extends VendureEntity {
    [key: string]: any;
    orderId: ID;
    riderCustomerId: ID;
    amount: number;
    tip: number;
    /** 其中动态激励（P3-1，分；已计入 amount，仅展示/对账） */
    bonus: number;
    /** 激励命中原因（高峰/预约兑现/冲单奖），null=无激励 */
    bonusNote: string | null;
    status: string;
    channelId: ID;
    constructor(input?: DeepPartial<RiderEarning>);
}
