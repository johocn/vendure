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
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.OrderReviewShopResolver = void 0;
const graphql_1 = require("@nestjs/graphql");
const core_1 = require("@vendure/core");
const order_review_service_1 = require("./order-review.service");
/** C 端：订单级评价（一单一评，送达后提交；骑手评分走 campusRateRider） */
let OrderReviewShopResolver = class OrderReviewShopResolver {
    constructor(reviews) {
        this.reviews = reviews;
    }
    /** 本单我的评价（null=未评价）：订单详情展示入口用 */
    async campusOrderReview(ctx, orderId) {
        return this.reviews.getByOrder(ctx, orderId);
    }
    async campusMyOrderReviews(ctx, skip, take) {
        return this.reviews.myReviews(ctx, skip, take);
    }
    async campusSubmitOrderReview(ctx, orderId, rating, tags, comment) {
        return this.reviews.submit(ctx, orderId, rating, tags, comment);
    }
};
exports.OrderReviewShopResolver = OrderReviewShopResolver;
__decorate([
    (0, graphql_1.Query)(),
    (0, core_1.Allow)(core_1.Permission.Authenticated),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)('orderId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext, Object]),
    __metadata("design:returntype", Promise)
], OrderReviewShopResolver.prototype, "campusOrderReview", null);
__decorate([
    (0, graphql_1.Query)(),
    (0, core_1.Allow)(core_1.Permission.Authenticated),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)({ name: 'skip', type: () => Number, nullable: true })),
    __param(2, (0, graphql_1.Args)({ name: 'take', type: () => Number, nullable: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext, Number, Number]),
    __metadata("design:returntype", Promise)
], OrderReviewShopResolver.prototype, "campusMyOrderReviews", null);
__decorate([
    (0, graphql_1.Mutation)(),
    (0, core_1.Allow)(core_1.Permission.Authenticated),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)('orderId')),
    __param(2, (0, graphql_1.Args)('rating')),
    __param(3, (0, graphql_1.Args)({ name: 'tags', type: () => [String], nullable: true })),
    __param(4, (0, graphql_1.Args)({ name: 'comment', type: () => String, nullable: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext, Object, Number, Array, String]),
    __metadata("design:returntype", Promise)
], OrderReviewShopResolver.prototype, "campusSubmitOrderReview", null);
exports.OrderReviewShopResolver = OrderReviewShopResolver = __decorate([
    (0, graphql_1.Resolver)(),
    __metadata("design:paramtypes", [order_review_service_1.OrderReviewService])
], OrderReviewShopResolver);
//# sourceMappingURL=order-review-shop.resolver.js.map