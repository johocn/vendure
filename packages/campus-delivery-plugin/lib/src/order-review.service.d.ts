import { CustomerService, ID, RequestContext, TransactionalConnection } from '@vendure/core';
/** 送达后可评价窗口（天）：与主流外卖一致，超窗口只读不可再评 */
export declare const ORDER_REVIEW_WINDOW_DAYS = 7;
/** C 端展示行（与 GraphQL CampusOrderReview 对齐） */
export interface OrderReviewRow {
    id: string;
    orderId: string;
    rating: number;
    tags: string[];
    comment: string | null;
    createdAt: Date;
}
/** 订单级评价（一单一评）：送达后本人可评，店铺评分 + 标签 + 文字；骑手分走 campusRateRider */
export declare class OrderReviewService {
    private connection;
    private customerService;
    constructor(connection: TransactionalConnection, customerService: CustomerService);
    private requireCustomer;
    /** 提交/覆盖本单评价：校验归属、送达、7 天窗口与评分边界；订单唯一索引兜底并发重复 */
    submit(ctx: RequestContext, orderId: ID, rating: number, tags?: string[] | null, comment?: string | null): Promise<OrderReviewRow>;
    /** 本单我的评价（null=未评价）：仅本人可查 */
    getByOrder(ctx: RequestContext, orderId: ID): Promise<OrderReviewRow | null>;
    /** 我的订单评价列表（倒序）：最多取 50 条 */
    myReviews(ctx: RequestContext, skip?: number, take?: number): Promise<OrderReviewRow[]>;
    /** tags 为 simple-array 文本（逗号分隔；兼容历史 JSON 数组），解析失败按无标签 */
    private toRow;
    /** 兼容不同驱动的返回结构：部分驱动把结果再包一层数组 */
    private rows;
}
