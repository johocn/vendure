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
exports.CampusMerchantStore = void 0;
const typeorm_1 = require("typeorm");
const core_1 = require("@vendure/core");
/**
 * 商户取货店铺坐标（多商户）：同一渠道（校园/店铺）下可有多个商户档口，
 * 商品通过 Product.customFields.campusStoreId 归属店铺，下单时把店铺坐标快照到订单。
 * 与校园渠道级兜底坐标 campus_fulfillment_config.storeLat/storeLng 并存：
 * 订单解析优先级 = 商品归属店铺 → 渠道默认店铺 → 渠道兜底坐标。
 */
let CampusMerchantStore = class CampusMerchantStore extends core_1.VendureEntity {
    constructor(input) {
        super(input);
    }
};
exports.CampusMerchantStore = CampusMerchantStore;
__decorate([
    (0, typeorm_1.Column)('int'),
    __metadata("design:type", Object)
], CampusMerchantStore.prototype, "channelId", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'varchar', length: 64 }),
    __metadata("design:type", String)
], CampusMerchantStore.prototype, "name", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'varchar', length: 255, nullable: true }),
    __metadata("design:type", Object)
], CampusMerchantStore.prototype, "address", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'varchar', length: 32, nullable: true }),
    __metadata("design:type", Object)
], CampusMerchantStore.prototype, "phone", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'float' }),
    __metadata("design:type", Number)
], CampusMerchantStore.prototype, "lat", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'float' }),
    __metadata("design:type", Number)
], CampusMerchantStore.prototype, "lng", void 0);
__decorate([
    (0, typeorm_1.Column)({ default: false }),
    __metadata("design:type", Boolean)
], CampusMerchantStore.prototype, "isDefault", void 0);
__decorate([
    (0, typeorm_1.Column)({ default: true }),
    __metadata("design:type", Boolean)
], CampusMerchantStore.prototype, "enabled", void 0);
exports.CampusMerchantStore = CampusMerchantStore = __decorate([
    (0, typeorm_1.Entity)(),
    (0, typeorm_1.Index)('IDX_campus_merchant_store_channel', ['channelId'])
    // 每渠道最多一个默认店铺。声明在元数据里（含 where）是为了让启动期 schema diff 认为
    // 库里这条部分唯一索引已登记，避免每次启动报「未登记差异：DROP INDEX」。
    ,
    (0, typeorm_1.Index)('IDX_campus_merchant_store_default', ['channelId'], { unique: true, where: '"isDefault" = true' }),
    __metadata("design:paramtypes", [Object])
], CampusMerchantStore);
//# sourceMappingURL=campus-merchant-store.entity.js.map