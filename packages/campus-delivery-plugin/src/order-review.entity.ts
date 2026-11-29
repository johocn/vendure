import { Column, Entity, Index } from 'typeorm';
import { DeepPartial, ID, VendureEntity } from '@vendure/core';

/**
 * 订单级评价（一单一评）：送达后 C 端对「本单」评分 + 标签 + 文字。
 * 骑手评分仍沿用 CampusRiderReview（campusRateRider），避免两套骑手口径。
 */
@Entity()
@Index('idx_campus_order_review_customer_created', ['customerId', 'createdAt'])
@Index('uq_campus_order_review_order', ['orderId'], { unique: true })
export class CampusOrderReview extends VendureEntity {
    @Column('int') channelId: ID;
    @Column('int') customerId: ID;
    /** 一单一评：唯一索引兜底并发重复提交 */
    @Column('int') orderId: ID;
    /** 本单评分 1-5 */
    @Column('int') rating: number;
    @Column({ type: 'simple-array', nullable: true }) tags: string[] | null;
    @Column({ type: 'varchar', length: 300, nullable: true }) comment: string | null;
    constructor(input?: DeepPartial<CampusOrderReview>) {
        super(input);
    }
}
