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
exports.CampusMerchantStoreService = void 0;
const common_1 = require("@nestjs/common");
const core_1 = require("@vendure/core");
const campus_merchant_store_entity_1 = require("./campus-merchant-store.entity");
const NAME_MAX = 64;
const ADDRESS_MAX = 255;
const PHONE_MAX = 32;
function cleanText(v, max, label) {
    if (v == null)
        return null;
    const s = String(v).trim();
    if (s.length > max)
        throw new core_1.UserInputError(`${label}最多 ${max} 个字符`);
    return s || null;
}
function cleanCoord(v, min, max, label) {
    const n = Number(v);
    if (!Number.isFinite(n) || n < min || n > max) {
        throw new core_1.UserInputError(`${label}需为 ${min} ~ ${max} 之间的数字`);
    }
    return n;
}
/**
 * 商户取货店铺坐标管理（多商户，p48）。
 * 一个渠道下可维护多个店铺，默认店铺用 isDefault 标记；下单快照优先级见 merchant-store.ts。
 */
let CampusMerchantStoreService = class CampusMerchantStoreService {
    constructor(connection) {
        this.connection = connection;
    }
    async list(ctx, channelId) {
        return this.connection.getRepository(ctx, campus_merchant_store_entity_1.CampusMerchantStore).find({
            where: { channelId: channelId },
            order: { isDefault: 'DESC', id: 'ASC' },
        });
    }
    async create(ctx, channelId, input) {
        const name = cleanText(input.name, NAME_MAX, '店铺名称');
        if (!name)
            throw new core_1.UserInputError('请填写店铺名称');
        const payload = {
            channelId,
            name,
            address: cleanText(input.address, ADDRESS_MAX, '店铺地址'),
            phone: cleanText(input.phone, PHONE_MAX, '联系电话'),
            lat: cleanCoord(input.lat, -90, 90, '纬度'),
            lng: cleanCoord(input.lng, -180, 180, '经度'),
            enabled: input.enabled !== false,
            isDefault: false,
        };
        const repo = this.connection.getRepository(ctx, campus_merchant_store_entity_1.CampusMerchantStore);
        const existing = await repo.count({ where: { channelId: channelId } });
        // 渠道第一个店铺自动设为默认，避免下单无默认店铺可回退
        const isDefault = input.isDefault === true || existing === 0;
        if (isDefault) {
            await repo.update({ channelId: channelId }, { isDefault: false });
        }
        const saved = await repo.save(Object.assign(Object.assign({}, payload), { isDefault }));
        return saved;
    }
    async update(ctx, id, channelId, input) {
        const repo = this.connection.getRepository(ctx, campus_merchant_store_entity_1.CampusMerchantStore);
        const row = await repo.findOne({ where: { id: id, channelId: channelId } });
        if (!row)
            throw new core_1.UserInputError('店铺不存在或不属于当前渠道');
        const patch = {};
        if (input.name !== undefined) {
            const name = cleanText(input.name, NAME_MAX, '店铺名称');
            if (!name)
                throw new core_1.UserInputError('请填写店铺名称');
            patch.name = name;
        }
        if (input.address !== undefined)
            patch.address = cleanText(input.address, ADDRESS_MAX, '店铺地址');
        if (input.phone !== undefined)
            patch.phone = cleanText(input.phone, PHONE_MAX, '联系电话');
        if (input.lat !== undefined)
            patch.lat = cleanCoord(input.lat, -90, 90, '纬度');
        if (input.lng !== undefined)
            patch.lng = cleanCoord(input.lng, -180, 180, '经度');
        if (input.enabled !== undefined)
            patch.enabled = input.enabled !== false;
        if (input.isDefault === true) {
            await repo.update({ channelId: channelId }, { isDefault: false });
            patch.isDefault = true;
            patch.enabled = true;
        }
        else if (input.isDefault === false && row.isDefault) {
            // 不允许把渠道唯一默认店铺降级为空：需先把其它店铺设为默认
            throw new core_1.UserInputError('请先把其它店铺设为默认，再取消当前默认店铺');
        }
        await repo.update(row.id, patch);
        return Object.assign(Object.assign({}, row), patch);
    }
    async remove(ctx, id, channelId) {
        const repo = this.connection.getRepository(ctx, campus_merchant_store_entity_1.CampusMerchantStore);
        const row = await repo.findOne({ where: { id: id, channelId: channelId } });
        if (!row)
            throw new core_1.UserInputError('店铺不存在或不属于当前渠道');
        // 商品归属清理：解除引用后，这些商品下单回退到渠道默认店铺
        await this.connection.rawConnection.query('UPDATE product p SET "customFieldsCampusstoreid" = NULL '
            + 'WHERE p."customFieldsCampusstoreid" = $1 '
            + 'AND EXISTS (SELECT 1 FROM product_channels_channel pc WHERE pc."productId" = p.id AND pc."channelId" = $2)', [String(row.id), channelId]);
        await repo.delete(row.id);
        if (row.isDefault) {
            const next = await repo.findOne({
                where: { channelId: channelId, enabled: true },
                order: { id: 'ASC' },
            });
            if (next)
                await repo.update(next.id, { isDefault: true });
        }
        return { ok: true };
    }
    /** 商家侧：当前渠道的店铺列表（商品归属选择用，含停用项） */
    async listForMerchant(ctx) {
        return this.list(ctx, Number(ctx.channelId));
    }
    /** 商品归属店铺：null/'' = 跟随渠道默认店铺 */
    async setProductStore(ctx, productId, storeId) {
        const product = await this.connection.getRepository(ctx, core_1.Product).createQueryBuilder('product')
            .leftJoin('product.channels', 'channel')
            .where('product.id = :id', { id: productId })
            .andWhere('channel.id = :ch', { ch: ctx.channelId })
            .getOne();
        if (!product)
            throw new core_1.UserInputError('商品不存在或不属于当前店铺');
        let value = null;
        if (storeId != null && String(storeId) !== '') {
            const sid = Number(storeId);
            if (!Number.isFinite(sid))
                throw new core_1.UserInputError('店铺 ID 不合法');
            const store = await this.connection.getRepository(ctx, campus_merchant_store_entity_1.CampusMerchantStore).findOne({
                where: { id: sid, channelId: ctx.channelId },
            });
            if (!store)
                throw new core_1.UserInputError('店铺不存在或不属于当前渠道');
            value = String(sid);
        }
        await this.connection.getRepository(ctx, core_1.Product).update(productId, {
            customFields: { campusStoreId: value },
        });
        return { ok: true, storeId: value };
    }
};
exports.CampusMerchantStoreService = CampusMerchantStoreService;
exports.CampusMerchantStoreService = CampusMerchantStoreService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [core_1.TransactionalConnection])
], CampusMerchantStoreService);
//# sourceMappingURL=campus-merchant-store.service.js.map