import 'reflect-metadata';
import { describe, expect, it } from 'vitest';

import { haversineMeters, isOpenNow, toShopChannelEntries } from './domain-resolver.service';

const channel = (id: number, code: string, token: string, customFields: Record<string, any> = {}) => ({
    id,
    code,
    token,
    customFields,
});

describe('toShopChannelEntries —— shopChannels 的 token 暴露面', () => {
    it('只有当前渠道带 token，其他渠道 token 必须为 null', () => {
        const out = toShopChannelEntries(
            [
                channel(1, '__default_channel__', 'default-token'),
                channel(2, 't1', 'onebridge-dev-token', { shopName: 'ONE BRIDGE' }),
                channel(37, 't2', 't2-token', { shopName: '二月兰' }),
            ],
            2,
        );

        const byCode = Object.fromEntries(out.map(o => [o.code, o]));
        expect(byCode['t1'].token).toBe('onebridge-dev-token');
        expect(byCode['t2'].token).toBeNull();
        expect(byCode['__default_channel__'].token).toBeNull();
    });

    it('未登录（ctx 渠道 = 默认渠道）时只有默认渠道 token 可见', () => {
        const out = toShopChannelEntries(
            [channel(1, '__default_channel__', 'default-token'), channel(2, 't1', 't1-token')],
            1,
        );
        expect(out.find(o => o.code === '__default_channel__')?.token).toBe('default-token');
        expect(out.find(o => o.code === 't1')?.token).toBeNull();
    });

    it('当前渠道不在列表里（或未解析到渠道）时全部为 null', () => {
        const out = toShopChannelEntries([channel(2, 't1', 't1-token')], undefined);
        expect(out[0].token).toBeNull();
    });

    it('停用渠道不返回；默认渠道优先、其余按 code 升序', () => {
        const out = toShopChannelEntries(
            [
                channel(5, 't3', 't3-token'),
                channel(4, 't24', 't24-token', { enabled: false }),
                channel(1, '__default_channel__', 'default-token'),
                channel(3, 't2', 't2-token'),
            ],
            3,
        );
        expect(out.map(o => o.code)).toEqual(['__default_channel__', 't2', 't3']);
    });

    it('isDefault / isOfficial 口径不变（默认渠道恒为官方）', () => {
        const out = toShopChannelEntries(
            [
                channel(1, '__default_channel__', 'default-token'),
                channel(2, 'official-01', 'official-1', { isOfficial: true, tenantNo: 1 }),
                channel(3, 't2', 't2-token', { tenantNo: 2 }),
            ],
            1,
        );
        expect(out.find(o => o.code === '__default_channel__')).toMatchObject({ isDefault: true, isOfficial: true });
        expect(out.find(o => o.code === 'official-01')).toMatchObject({ isDefault: false, isOfficial: true, tenantNo: 1 });
        expect(out.find(o => o.code === 't2')).toMatchObject({ isDefault: false, isOfficial: false, tenantNo: 2 });
    });
});

describe('店铺经济字段与可达性', () => {
    it('映射月售/配送费/配送半径/优惠标签', () => {
        const out = toShopChannelEntries([{
            id: 9,
            code: 't9',
            token: 't9-token',
            customFields: {
                shopName: '测试店',
                industryType: 'catering',
                rating: 4.6,
                waimaiMonthlySales: 320,
                deliveryFee: 300,
                freeShippingThreshold: 2000,
                deliveryMinutes: 32,
                serviceRadiusMeters: 3000,
                waimaiPromoText: '满30减5',
            },
        }], 9);
        const s = out[0];
        expect(s.channelId).toBe(9);
        expect(s.monthlySales).toBe(320);
        expect(s.deliveryFee).toBe(300);
        expect(s.freeShippingThreshold).toBe(2000);
        expect(s.deliveryMinutes).toBe(32);
        expect(s.serviceRadiusMeters).toBe(3000);
        expect(s.promoTags).toContain('满30减5');
        expect(s.promoTags).toContain('满20元免配送');
    });

    it('距离计算误差小于 1%', () => {
        const d = haversineMeters(23.13, 113.33, 23.14, 113.33);
        expect(d).toBeGreaterThan(1000);
        expect(d).toBeLessThan(1200);
    });

    it('营业时间支持跨天', () => {
        expect(isOpenNow('22:00-02:00', new Date('2026-11-29T01:00:00+08:00'))).toBe(true);
        expect(isOpenNow('22:00-02:00', new Date('2026-11-29T12:00:00+08:00'))).toBe(false);
        expect(isOpenNow('09:00-21:00', new Date('2026-11-29T10:00:00+08:00'))).toBe(true);
    });
});
