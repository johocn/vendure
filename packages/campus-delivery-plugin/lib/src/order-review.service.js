"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.OrderReviewService = exports.ORDER_REVIEW_WINDOW_DAYS = void 0;
const common_1 = require("@nestjs/common");
const core_1 = require("@vendure/core");
const DAY_MS = 86400000;
/** 送达后可评价窗口（天）：与主流外卖一致，超窗口只读不可再评 */
exports.ORDER_REVIEW_WINDOW_DAYS = 7;
const TAGS_MAX = 5;
const TAG_LEN_MAX = 12;
const COMMENT_MAX = 300;
/** 订单级评价（一单一评）：送达后本人可评，店铺评分 + 标签 + 文字；骑手分走 campusRateRider */
let OrderReviewService = class OrderReviewService {
    constructor(connection, customerService) {
        this.connection = connection;
        this.customerService = customerService;
    }
    async requireCustomer(ctx) {
        if (!ctx.activeUserId)
            throw new core_1.ForbiddenError();
        const customer = await this.customerService.findOneByUserId(ctx, ctx.activeUserId);
        if (!customer)
            throw new core_1.ForbiddenError();
        return customer;
    }
    /** 提交/覆盖本单评价：校验归属、送达、7 天窗口与评分边界；订单唯一索引兜底并发重复 */
    async submit(ctx, orderId, rating, tags, comment) {
        var _a, _b, _c;
        const customer = await this.requireCustomer(ctx);
        const score = Math.floor(Number(rating));
        if (!Number.isFinite(score) || score < 1 || score > 5)
            throw new core_1.UserInputError('评分应为 1-5 分');
        const tagList = (tags !== null && tags !== void 0 ? tags : []).map(t => String(t !== null && t !== void 0 ? t : '').trim()).filter(Boolean);
        if (tagList.length > TAGS_MAX)
            throw new core_1.UserInputError(`评价标签最多 ${TAGS_MAX} 个`);
        if (tagList.some(t => t.length > TAG_LEN_MAX))
            throw new core_1.UserInputError(`单个评价标签最多 ${TAG_LEN_MAX} 字`);
        const text = String(comment !== null && comment !== void 0 ? comment : '').trim();
        if (text.length > COMMENT_MAX)
            throw new core_1.UserInputError(`评价内容最多 ${COMMENT_MAX} 字`);
        const order = await this.connection.getRepository(ctx, core_1.Order).findOne({
            where: { id: orderId },
            relations: ['customer'],
        });
        if (!order)
            throw new core_1.UserInputError('订单不存在');
        if (String((_b = (_a = order.customer) === null || _a === void 0 ? void 0 : _a.id) !== null && _b !== void 0 ? _b : '') !== String(customer.id))
            throw new core_1.ForbiddenError();
        const cf = ((_c = order.customFields) !== null && _c !== void 0 ? _c : {});
        const delivered = cf.deliveryStatus === 'delivered' ||
            cf.hallStatus === 'delivered' ||
            order.state === 'Delivered';
        if (!delivered)
            throw new core_1.UserInputError('订单送达后才能评价');
        const deliveredAt = cf.deliveredAt ? new Date(cf.deliveredAt) : null;
        if (deliveredAt && Date.now() - deliveredAt.getTime() > exports.ORDER_REVIEW_WINDOW_DAYS * DAY_MS) {
            throw new core_1.UserInputError(`订单送达已超过 ${exports.ORDER_REVIEW_WINDOW_DAYS} 天，无法评价`);
        }
        const rows = await this.connection.rawConnection.query('INSERT INTO campus_order_review ("channelId", "customerId", "orderId", rating, tags, comment) '
            + 'VALUES ($1, $2, $3, $4, $5, $6) '
            + 'ON CONFLICT ("orderId") DO UPDATE SET rating = EXCLUDED.rating, tags = EXCLUDED.tags, '
            + 'comment = EXCLUDED.comment, "updatedAt" = now() '
            + 'WHERE campus_order_review."customerId" = EXCLUDED."customerId" '
            + 'RETURNING id, "orderId", rating, tags, comment, "createdAt"', [Number(ctx.channelId), Number(customer.id), Number(order.id), score,
            tagList.length ? tagList.join(',') : null, text || null]);
        const row = this.rows(rows)[0];
        if (!row)
            throw new core_1.ForbiddenError();
        return this.toRow(row);
    }
    /** 本单我的评价（null=未评价）：仅本人可查 */
    async getByOrder(ctx, orderId) {
        const customer = await this.requireCustomer(ctx);
        const rows = await this.connection.rawConnection.query('SELECT id, "orderId", rating, tags, comment, "createdAt" FROM campus_order_review '
            + 'WHERE "orderId" = $1 AND "customerId" = $2 LIMIT 1', [Number(orderId), Number(customer.id)]);
        const row = this.rows(rows)[0];
        return row ? this.toRow(row) : null;
    }
    /** 我的订单评价列表（倒序）：最多取 50 条 */
    async myReviews(ctx, skip, take) {
        const customer = await this.requireCustomer(ctx);
        const offset = Math.max(0, Math.floor(Number(skip !== null && skip !== void 0 ? skip : 0)) || 0);
        const limit = Math.min(50, Math.max(1, Math.floor(Number(take !== null && take !== void 0 ? take : 20)) || 20));
        const rows = await this.connection.rawConnection.query('SELECT id, "orderId", rating, tags, comment, "createdAt" FROM campus_order_review '
            + 'WHERE "customerId" = $1 ORDER BY "createdAt" DESC LIMIT $2 OFFSET $3', [Number(customer.id), limit, offset]);
        return this.rows(rows).map(r => this.toRow(r));
    }
    /** tags 为 simple-array 文本（逗号分隔；兼容历史 JSON 数组），解析失败按无标签 */
    toRow(r) {
        let tags = [];
        if (r.tags != null) {
            const raw = String(r.tags);
            if (raw.trim().startsWith('[')) {
                try {
                    const parsed = JSON.parse(raw);
                    if (Array.isArray(parsed))
                        tags = parsed.map(v => String(v)).filter(Boolean);
                }
                catch (_a) {
                    tags = [];
                }
            }
            else {
                tags = raw.split(',').map(v => v.trim()).filter(Boolean);
            }
        }
        return {
            id: String(r.id),
            orderId: String(r.orderId),
            rating: Number(r.rating) || 0,
            tags,
            comment: r.comment == null ? null : String(r.comment),
            createdAt: new Date(r.createdAt),
        };
    }
    /** 兼容不同驱动的返回结构：部分驱动把结果再包一层数组 */
    rows(result) {
        if (!Array.isArray(result))
            return [];
        return Array.isArray(result[0]) ? result[0] : result;
    }
};
exports.OrderReviewService = OrderReviewService;
exports.OrderReviewService = OrderReviewService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [core_1.TransactionalConnection,
        core_1.CustomerService])
], OrderReviewService);
//# sourceMappingURL=order-review.service.js.map