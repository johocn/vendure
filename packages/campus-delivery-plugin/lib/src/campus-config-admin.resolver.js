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
exports.CampusConfigAdminResolver = void 0;
const graphql_1 = require("@nestjs/graphql");
const core_1 = require("@vendure/core");
const graphql_2 = require("graphql");
const campus_config_service_1 = require("./campus-config.service");
const campus_merchant_store_service_1 = require("./campus-merchant-store.service");
const errand_service_1 = require("./errand.service");
const merchant_admin_service_1 = require("./merchant-admin.service");
const permissions_1 = require("./permissions");
const shipping_profile_ensure_service_1 = require("./shipping-profile-ensure.service");
const waimai_store_service_1 = require("./waimai-store.service");
let CampusConfigAdminResolver = class CampusConfigAdminResolver {
    constructor(config, errand, stores, profileEnsure, merchant, merchantStores) {
        this.config = config;
        this.errand = errand;
        this.stores = stores;
        this.profileEnsure = profileEnsure;
        this.merchant = merchant;
        this.merchantStores = merchantStores;
    }
    async campusSchools(ctx) {
        return this.config.listSchools(ctx);
    }
    async campusCreateSchool(ctx, name, province, city, districts) {
        return this.config.createSchool(ctx, name, { province, city, districts });
    }
    async campusUpdateSchool(ctx, id, name, enabled, sort, province, city, districts) {
        return this.config.updateSchool(ctx, Number(id), { name, enabled, sort, province, city, districts });
    }
    async campusDeleteSchool(ctx, id) {
        return this.config.deleteSchool(ctx, Number(id));
    }
    async campusZones(ctx) {
        return this.config.listZones(ctx);
    }
    async campusBuildings(ctx, zoneId) {
        return this.config.listBuildings(ctx, zoneId != null ? Number(zoneId) : undefined);
    }
    async campusConfig(ctx) {
        return this.toConfigView(await this.config.getConfig(ctx));
    }
    async campusCreateZone(ctx, name, fee, schoolId) {
        return this.config.createZone(ctx, name, fee, schoolId != null ? Number(schoolId) : null);
    }
    async campusUpdateZone(ctx, id, name, fee, schoolId) {
        return this.config.updateZone(ctx, Number(id), {
            name,
            fee,
            schoolId: schoolId !== undefined ? (schoolId != null ? Number(schoolId) : null) : undefined,
        });
    }
    async campusDeleteBuilding(ctx, id) {
        return this.config.deleteBuilding(ctx, Number(id));
    }
    async campusCreateBuilding(ctx, name, zoneId, detail, lat, lng, province, city, district, address) {
        return this.config.createBuilding(ctx, name, Number(zoneId), detail, lat, lng, {
            province,
            city,
            district,
            address,
        });
    }
    async campusUpdateBuilding(ctx, id, input) {
        return this.config.updateBuilding(ctx, Number(id), input);
    }
    async campusUpdateConfig(ctx, input) {
        return this.toConfigView(await this.config.updateConfig(ctx, input));
    }
    async campusCreateSlot(ctx, input) {
        return this.config.createSlot(ctx, input);
    }
    async campusUpdateSlot(ctx, id, input) {
        return this.config.updateSlot(ctx, id, input);
    }
    async campusSlots(ctx) {
        return this.config.listSlots(ctx);
    }
    /** R5 跑腿单：幂等创建 0 元载体商品（SKU 查重），C 端 addItemToOrder 用其 variantId */
    async campusEnsureErrandProducts(ctx) {
        const { variantId, sku } = await this.errand.ensureErrandProduct(ctx);
        return { variantId, sku };
    }
    /** 拾光达店铺配置：平台超管看全店铺；租户管理员仅看本渠道 */
    async campusStoreConfigs(ctx) {
        const all = await this.stores.listStoreConfigs(ctx);
        if (this.isPlatformAdmin(ctx))
            return all;
        return all.filter(s => Number(s.channelId) === Number(ctx.channelId));
    }
    async campusUpdateStoreConfig(ctx, channelId, input) {
        this.assertChannelScope(ctx, Number(channelId));
        return this.stores.updateStoreConfig(ctx, Number(channelId), input);
    }
    /** 商户取货店铺坐标（多商户，p48）：按渠道列出全部店铺（含停用） */
    async campusMerchantStores(ctx, channelId) {
        this.assertChannelScope(ctx, Number(channelId));
        return this.merchantStores.list(ctx, Number(channelId));
    }
    async campusCreateMerchantStore(ctx, channelId, input) {
        this.assertChannelScope(ctx, Number(channelId));
        return this.merchantStores.create(ctx, Number(channelId), input);
    }
    async campusUpdateMerchantStore(ctx, channelId, id, input) {
        this.assertChannelScope(ctx, Number(channelId));
        return this.merchantStores.update(ctx, id, Number(channelId), input);
    }
    async campusDeleteMerchantStore(ctx, channelId, id) {
        this.assertChannelScope(ctx, Number(channelId));
        return this.merchantStores.remove(ctx, id, Number(channelId));
    }
    /** 运营中心推送/重推外部快递（R2 待推送、R3 外部策略；复用商家侧同源实现，带渠道归属校验） */
    async campusAdminDispatchExternal(ctx, orderId, provider) {
        return this.merchant.dispatchExternal(ctx, orderId, provider);
    }
    /** 运营中心取消外部快递（换一家重推前，或运力失败回落大厅） */
    async campusAdminCancelExternal(ctx, orderId, reason) {
        return this.merchant.cancelExternal(ctx, orderId, reason);
    }
    /** R2/R4 档案冲突治本：get-or-create 渠道合并默认配送档案（store-pickup+courier-delivery）并补绑未绑档案变体 */
    async campusEnsureDefaultShippingProfile(ctx, channelId) {
        this.assertChannelScope(ctx, Number(channelId));
        return this.profileEnsure.ensureDefaultShippingProfile(ctx, Number(channelId));
    }
    /** JSON 列在 GraphQL 侧按 String 契约下发（前端解析编辑）：避免对象被 String 序列化直接报错 */
    toConfigView(cfg) {
        return Object.assign(Object.assign({}, cfg), { deliveryFeeTiers: (cfg === null || cfg === void 0 ? void 0 : cfg.deliveryFeeTiers) ? JSON.stringify(cfg.deliveryFeeTiers) : null, riderIncentive: (cfg === null || cfg === void 0 ? void 0 : cfg.riderIncentive) ? JSON.stringify(cfg.riderIncentive) : null });
    }
    /** 平台超管（跨租户视角）判定：与 cjk wallet-admin 同口径 */
    isPlatformAdmin(ctx) {
        return ctx.userHasPermissions([core_1.Permission.SuperAdmin]);
    }
    /** 租户隔离：平台超管可操作任意渠道，租户管理员只能操作当前渠道（防跨店铺改他人履约配置） */
    assertChannelScope(ctx, channelId) {
        if (this.isPlatformAdmin(ctx))
            return;
        if (Number(channelId) === Number(ctx.channelId))
            return;
        throw new core_1.UserInputError('无权操作其他店铺的履约配置');
    }
};
exports.CampusConfigAdminResolver = CampusConfigAdminResolver;
__decorate([
    (0, graphql_1.Query)(),
    (0, core_1.Allow)(permissions_1.CampusPermissions.CampusConfig),
    __param(0, (0, core_1.Ctx)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext]),
    __metadata("design:returntype", Promise)
], CampusConfigAdminResolver.prototype, "campusSchools", null);
__decorate([
    (0, graphql_1.Mutation)(),
    (0, core_1.Allow)(permissions_1.CampusPermissions.CampusConfig),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)('name')),
    __param(2, (0, graphql_1.Args)({ name: 'province', type: () => String, nullable: true })),
    __param(3, (0, graphql_1.Args)({ name: 'city', type: () => String, nullable: true })),
    __param(4, (0, graphql_1.Args)({ name: 'districts', type: () => String, nullable: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext, String, String, String, String]),
    __metadata("design:returntype", Promise)
], CampusConfigAdminResolver.prototype, "campusCreateSchool", null);
__decorate([
    (0, graphql_1.Mutation)(),
    (0, core_1.Allow)(permissions_1.CampusPermissions.CampusConfig),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)('id')),
    __param(2, (0, graphql_1.Args)({ name: 'name', type: () => String, nullable: true })),
    __param(3, (0, graphql_1.Args)({ name: 'enabled', type: () => Boolean, nullable: true })),
    __param(4, (0, graphql_1.Args)({ name: 'sort', type: () => Number, nullable: true })),
    __param(5, (0, graphql_1.Args)({ name: 'province', type: () => String, nullable: true })),
    __param(6, (0, graphql_1.Args)({ name: 'city', type: () => String, nullable: true })),
    __param(7, (0, graphql_1.Args)({ name: 'districts', type: () => String, nullable: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext, Object, String, Boolean, Number, String, String, String]),
    __metadata("design:returntype", Promise)
], CampusConfigAdminResolver.prototype, "campusUpdateSchool", null);
__decorate([
    (0, graphql_1.Mutation)(),
    (0, core_1.Allow)(permissions_1.CampusPermissions.CampusConfig),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext, Object]),
    __metadata("design:returntype", Promise)
], CampusConfigAdminResolver.prototype, "campusDeleteSchool", null);
__decorate([
    (0, graphql_1.Query)(),
    (0, core_1.Allow)(permissions_1.CampusPermissions.CampusConfig),
    __param(0, (0, core_1.Ctx)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext]),
    __metadata("design:returntype", Promise)
], CampusConfigAdminResolver.prototype, "campusZones", null);
__decorate([
    (0, graphql_1.Query)(),
    (0, core_1.Allow)(permissions_1.CampusPermissions.CampusConfig),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)({ name: 'zoneId', nullable: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext, Object]),
    __metadata("design:returntype", Promise)
], CampusConfigAdminResolver.prototype, "campusBuildings", null);
__decorate([
    (0, graphql_1.Query)(),
    (0, core_1.Allow)(permissions_1.CampusPermissions.CampusConfig),
    __param(0, (0, core_1.Ctx)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext]),
    __metadata("design:returntype", Promise)
], CampusConfigAdminResolver.prototype, "campusConfig", null);
__decorate([
    (0, graphql_1.Mutation)(),
    (0, core_1.Allow)(permissions_1.CampusPermissions.CampusConfig),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)('name')),
    __param(2, (0, graphql_1.Args)('fee')),
    __param(3, (0, graphql_1.Args)({ name: 'schoolId', type: () => graphql_2.GraphQLID, nullable: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext, String, Number, Object]),
    __metadata("design:returntype", Promise)
], CampusConfigAdminResolver.prototype, "campusCreateZone", null);
__decorate([
    (0, graphql_1.Mutation)(),
    (0, core_1.Allow)(permissions_1.CampusPermissions.CampusConfig),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)('id')),
    __param(2, (0, graphql_1.Args)({ name: 'name', type: () => String, nullable: true })),
    __param(3, (0, graphql_1.Args)({ name: 'fee', type: () => Number, nullable: true })),
    __param(4, (0, graphql_1.Args)({ name: 'schoolId', type: () => graphql_2.GraphQLID, nullable: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext, Object, String, Number, Object]),
    __metadata("design:returntype", Promise)
], CampusConfigAdminResolver.prototype, "campusUpdateZone", null);
__decorate([
    (0, graphql_1.Mutation)(),
    (0, core_1.Allow)(permissions_1.CampusPermissions.CampusConfig),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext, Object]),
    __metadata("design:returntype", Promise)
], CampusConfigAdminResolver.prototype, "campusDeleteBuilding", null);
__decorate([
    (0, graphql_1.Mutation)(),
    (0, core_1.Allow)(permissions_1.CampusPermissions.CampusConfig),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)('name')),
    __param(2, (0, graphql_1.Args)('zoneId')),
    __param(3, (0, graphql_1.Args)('detail', { nullable: true })),
    __param(4, (0, graphql_1.Args)('lat', { nullable: true, type: () => Number })),
    __param(5, (0, graphql_1.Args)('lng', { nullable: true, type: () => Number })),
    __param(6, (0, graphql_1.Args)({ name: 'province', type: () => String, nullable: true })),
    __param(7, (0, graphql_1.Args)({ name: 'city', type: () => String, nullable: true })),
    __param(8, (0, graphql_1.Args)({ name: 'district', type: () => String, nullable: true })),
    __param(9, (0, graphql_1.Args)({ name: 'address', type: () => String, nullable: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext, String, Object, String, Number, Number, String, String, String, String]),
    __metadata("design:returntype", Promise)
], CampusConfigAdminResolver.prototype, "campusCreateBuilding", null);
__decorate([
    (0, graphql_1.Mutation)(),
    (0, core_1.Allow)(permissions_1.CampusPermissions.CampusConfig),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)('id')),
    __param(2, (0, graphql_1.Args)('input')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext, Object, Object]),
    __metadata("design:returntype", Promise)
], CampusConfigAdminResolver.prototype, "campusUpdateBuilding", null);
__decorate([
    (0, graphql_1.Mutation)(),
    (0, core_1.Allow)(permissions_1.CampusPermissions.CampusConfig),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)('input')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext, Object]),
    __metadata("design:returntype", Promise)
], CampusConfigAdminResolver.prototype, "campusUpdateConfig", null);
__decorate([
    (0, graphql_1.Mutation)(),
    (0, core_1.Allow)(permissions_1.CampusPermissions.CampusConfig),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)('input')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext, Object]),
    __metadata("design:returntype", Promise)
], CampusConfigAdminResolver.prototype, "campusCreateSlot", null);
__decorate([
    (0, graphql_1.Mutation)(),
    (0, core_1.Allow)(permissions_1.CampusPermissions.CampusConfig),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)('id')),
    __param(2, (0, graphql_1.Args)('input')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext, Number, Object]),
    __metadata("design:returntype", Promise)
], CampusConfigAdminResolver.prototype, "campusUpdateSlot", null);
__decorate([
    (0, graphql_1.Query)(),
    (0, core_1.Allow)(permissions_1.CampusPermissions.CampusConfig),
    __param(0, (0, core_1.Ctx)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext]),
    __metadata("design:returntype", Promise)
], CampusConfigAdminResolver.prototype, "campusSlots", null);
__decorate([
    (0, graphql_1.Mutation)(),
    (0, core_1.Allow)(permissions_1.CampusPermissions.CampusConfig),
    __param(0, (0, core_1.Ctx)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext]),
    __metadata("design:returntype", Promise)
], CampusConfigAdminResolver.prototype, "campusEnsureErrandProducts", null);
__decorate([
    (0, graphql_1.Query)(),
    (0, core_1.Allow)(permissions_1.CampusPermissions.CampusConfig),
    __param(0, (0, core_1.Ctx)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext]),
    __metadata("design:returntype", Promise)
], CampusConfigAdminResolver.prototype, "campusStoreConfigs", null);
__decorate([
    (0, graphql_1.Mutation)(),
    (0, core_1.Allow)(permissions_1.CampusPermissions.CampusConfig),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)('channelId')),
    __param(2, (0, graphql_1.Args)('input')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext, Object, Object]),
    __metadata("design:returntype", Promise)
], CampusConfigAdminResolver.prototype, "campusUpdateStoreConfig", null);
__decorate([
    (0, graphql_1.Query)(),
    (0, core_1.Allow)(permissions_1.CampusPermissions.CampusConfig),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)('channelId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext, Object]),
    __metadata("design:returntype", Promise)
], CampusConfigAdminResolver.prototype, "campusMerchantStores", null);
__decorate([
    (0, graphql_1.Mutation)(),
    (0, core_1.Allow)(permissions_1.CampusPermissions.CampusConfig),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)('channelId')),
    __param(2, (0, graphql_1.Args)('input')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext, Object, Object]),
    __metadata("design:returntype", Promise)
], CampusConfigAdminResolver.prototype, "campusCreateMerchantStore", null);
__decorate([
    (0, graphql_1.Mutation)(),
    (0, core_1.Allow)(permissions_1.CampusPermissions.CampusConfig),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)('channelId')),
    __param(2, (0, graphql_1.Args)('id')),
    __param(3, (0, graphql_1.Args)('input')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext, Object, Object, Object]),
    __metadata("design:returntype", Promise)
], CampusConfigAdminResolver.prototype, "campusUpdateMerchantStore", null);
__decorate([
    (0, graphql_1.Mutation)(),
    (0, core_1.Allow)(permissions_1.CampusPermissions.CampusConfig),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)('channelId')),
    __param(2, (0, graphql_1.Args)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext, Object, Object]),
    __metadata("design:returntype", Promise)
], CampusConfigAdminResolver.prototype, "campusDeleteMerchantStore", null);
__decorate([
    (0, graphql_1.Mutation)(),
    (0, core_1.Allow)(permissions_1.CampusPermissions.CampusDispatch),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)('orderId')),
    __param(2, (0, graphql_1.Args)('provider')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext, Object, String]),
    __metadata("design:returntype", Promise)
], CampusConfigAdminResolver.prototype, "campusAdminDispatchExternal", null);
__decorate([
    (0, graphql_1.Mutation)(),
    (0, core_1.Allow)(permissions_1.CampusPermissions.CampusDispatch),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)('orderId')),
    __param(2, (0, graphql_1.Args)({ name: 'reason', type: () => String, nullable: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext, Object, String]),
    __metadata("design:returntype", Promise)
], CampusConfigAdminResolver.prototype, "campusAdminCancelExternal", null);
__decorate([
    (0, graphql_1.Mutation)(),
    (0, core_1.Allow)(permissions_1.CampusPermissions.CampusConfig),
    __param(0, (0, core_1.Ctx)()),
    __param(1, (0, graphql_1.Args)('channelId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [core_1.RequestContext, Object]),
    __metadata("design:returntype", Promise)
], CampusConfigAdminResolver.prototype, "campusEnsureDefaultShippingProfile", null);
exports.CampusConfigAdminResolver = CampusConfigAdminResolver = __decorate([
    (0, graphql_1.Resolver)(),
    __metadata("design:paramtypes", [campus_config_service_1.CampusConfigService,
        errand_service_1.ErrandService,
        waimai_store_service_1.WaimaiStoreService,
        shipping_profile_ensure_service_1.ShippingProfileEnsureService,
        merchant_admin_service_1.MerchantAdminService,
        campus_merchant_store_service_1.CampusMerchantStoreService])
], CampusConfigAdminResolver);
//# sourceMappingURL=campus-config-admin.resolver.js.map