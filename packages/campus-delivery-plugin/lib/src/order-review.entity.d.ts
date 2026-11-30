import { DeepPartial, ID, VendureEntity } from '@vendure/core';
/**
 * 订单级评价（一单一评）：送达后 C 端对「本单」评分 + 标签 + 文字。
 * 骑手评分仍沿用 CampusRiderReview（campusRateRider），避免两套骑手口径。
 */
export declare class CampusOrderReview extends VendureEntity {
    channelId: ID;
    customerId: ID;
    /** 一单一评：唯一索引兜底并发重复提交 */
    orderId: ID;
    /** 本单评分 1-5 */
    rating: number;
    tags: string[] | null;
    comment: string | null;
    constructor(input?: DeepPartial<CampusOrderReview>);
}
