import { Injectable } from '@nestjs/common';
import { ID, Product, RequestContext, TransactionalConnection, UserInputError } from '@vendure/core';
import { CampusMerchantStore } from './campus-merchant-store.entity';

export interface MerchantStoreInput {
    name?: string | null;
    address?: string | null;
    phone?: string | null;
    lat?: number | null;
    lng?: number | null;
    isDefault?: boolean | null;
    enabled?: boolean | null;
}

const NAME_MAX = 64;
const ADDRESS_MAX = 255;
const PHONE_MAX = 32;

function cleanText(v: unknown, max: number, label: string): string | null {
    if (v == null) return null;
    const s = String(v).trim();
    if (s.length > max) throw new UserInputError(`${label}最多 ${max} 个字符`);
    return s || null;
}

function cleanCoord(v: unknown, min: number, max: number, label: string): number {
    const n = Number(v);
    if (!Number.isFinite(n) || n < min || n > max) {
        throw new UserInputError(`${label}需为 ${min} ~ ${max} 之间的数字`);
    }
    return n;
}

/**
 * 商户取货店铺坐标管理（多商户，p48）。
 * 一个渠道下可维护多个店铺，默认店铺用 isDefault 标记；下单快照优先级见 merchant-store.ts。
 */
@Injectable()
export class CampusMerchantStoreService {
    constructor(private connection: TransactionalConnection) {}

    async list(ctx: RequestContext, channelId: number): Promise<CampusMerchantStore[]> {
        return this.connection.getRepository(ctx, CampusMerchantStore).find({
            where: { channelId: channelId as any },
            order: { isDefault: 'DESC', id: 'ASC' },
        });
    }

    async create(ctx: RequestContext, channelId: number, input: MerchantStoreInput) {
        const name = cleanText(input.name, NAME_MAX, '店铺名称');
        if (!name) throw new UserInputError('请填写店铺名称');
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
        const repo = this.connection.getRepository(ctx, CampusMerchantStore);
        const existing = await repo.count({ where: { channelId: channelId as any } });
        // 渠道第一个店铺自动设为默认，避免下单无默认店铺可回退
        const isDefault = input.isDefault === true || existing === 0;
        if (isDefault) {
            await repo.update({ channelId: channelId as any }, { isDefault: false } as any);
        }
        const saved = await repo.save({ ...payload, isDefault } as any);
        return saved;
    }

    async update(ctx: RequestContext, id: ID, channelId: number, input: MerchantStoreInput) {
        const repo = this.connection.getRepository(ctx, CampusMerchantStore);
        const row = await repo.findOne({ where: { id: id as any, channelId: channelId as any } });
        if (!row) throw new UserInputError('店铺不存在或不属于当前渠道');
        const patch: Record<string, any> = {};
        if (input.name !== undefined) {
            const name = cleanText(input.name, NAME_MAX, '店铺名称');
            if (!name) throw new UserInputError('请填写店铺名称');
            patch.name = name;
        }
        if (input.address !== undefined) patch.address = cleanText(input.address, ADDRESS_MAX, '店铺地址');
        if (input.phone !== undefined) patch.phone = cleanText(input.phone, PHONE_MAX, '联系电话');
        if (input.lat !== undefined) patch.lat = cleanCoord(input.lat, -90, 90, '纬度');
        if (input.lng !== undefined) patch.lng = cleanCoord(input.lng, -180, 180, '经度');
        if (input.enabled !== undefined) patch.enabled = input.enabled !== false;
        if (input.isDefault === true) {
            await repo.update({ channelId: channelId as any }, { isDefault: false } as any);
            patch.isDefault = true;
            patch.enabled = true;
        } else if (input.isDefault === false && row.isDefault) {
            // 不允许把渠道唯一默认店铺降级为空：需先把其它店铺设为默认
            throw new UserInputError('请先把其它店铺设为默认，再取消当前默认店铺');
        }
        await repo.update(row.id, patch as any);
        return { ...row, ...patch };
    }

    async remove(ctx: RequestContext, id: ID, channelId: number) {
        const repo = this.connection.getRepository(ctx, CampusMerchantStore);
        const row = await repo.findOne({ where: { id: id as any, channelId: channelId as any } });
        if (!row) throw new UserInputError('店铺不存在或不属于当前渠道');
        // 商品归属清理：解除引用后，这些商品下单回退到渠道默认店铺
        await this.connection.rawConnection.query(
            'UPDATE product p SET "customFieldsCampusstoreid" = NULL '
            + 'WHERE p."customFieldsCampusstoreid" = $1 '
            + 'AND EXISTS (SELECT 1 FROM product_channels_channel pc WHERE pc."productId" = p.id AND pc."channelId" = $2)',
            [String(row.id), channelId],
        );
        await repo.delete(row.id);
        if (row.isDefault) {
            const next = await repo.findOne({
                where: { channelId: channelId as any, enabled: true as any },
                order: { id: 'ASC' },
            });
            if (next) await repo.update(next.id, { isDefault: true } as any);
        }
        return { ok: true };
    }

    /** 商家侧：当前渠道的店铺列表（商品归属选择用，含停用项） */
    async listForMerchant(ctx: RequestContext) {
        return this.list(ctx, Number(ctx.channelId));
    }

    /** 商品归属店铺：null/'' = 跟随渠道默认店铺 */
    async setProductStore(ctx: RequestContext, productId: ID, storeId: ID | null) {
        const product = await this.connection.getRepository(ctx, Product).createQueryBuilder('product')
            .leftJoin('product.channels', 'channel')
            .where('product.id = :id', { id: productId as any })
            .andWhere('channel.id = :ch', { ch: ctx.channelId as any })
            .getOne();
        if (!product) throw new UserInputError('商品不存在或不属于当前店铺');
        let value: string | null = null;
        if (storeId != null && String(storeId) !== '') {
            const sid = Number(storeId);
            if (!Number.isFinite(sid)) throw new UserInputError('店铺 ID 不合法');
            const store = await this.connection.getRepository(ctx, CampusMerchantStore).findOne({
                where: { id: sid as any, channelId: ctx.channelId as any },
            });
            if (!store) throw new UserInputError('店铺不存在或不属于当前渠道');
            value = String(sid);
        }
        await this.connection.getRepository(ctx, Product).update(productId, {
            customFields: { campusStoreId: value },
        } as any);
        return { ok: true, storeId: value };
    }
}
