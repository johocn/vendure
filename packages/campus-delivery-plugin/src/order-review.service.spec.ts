import { describe, expect, it, vi } from 'vitest';
import { OrderReviewService } from './order-review.service';

/** 构造最小依赖：订单归属 / 送达状态 / 原始 SQL 返回可控 */
function makeEnv(order: any, opts: { row?: any } = {}) {
    const query = vi.fn().mockResolvedValue([[opts.row ?? {
        id: 1, orderId: order?.id ?? 1, rating: 5, tags: '口味赞,配送快',
        comment: '很好', createdAt: new Date('2026-11-26T10:00:00Z'),
    }]]);
    const orderRepo = { findOne: vi.fn().mockResolvedValue(order) };
    const conn = {
        getRepository: vi.fn(() => orderRepo),
        rawConnection: { query },
    } as any;
    const customerService = { findOneByUserId: vi.fn().mockResolvedValue({ id: 7 }) } as any;
    const svc = new OrderReviewService(conn, customerService);
    return { svc, query, orderRepo, customerService };
}

const ctx = { channelId: 1, activeUserId: 9 } as any;

describe('OrderReviewService 订单评价前置校验', () => {
    const deliveredOrder = {
        id: 100, state: 'Delivered', customer: { id: 7 },
        customFields: { deliveryStatus: 'delivered', deliveredAt: new Date() },
    };

    it('未登录 → 拒绝', async () => {
        const { svc } = makeEnv(deliveredOrder);
        await expect(svc.submit({ channelId: 1, activeUserId: undefined } as any, 100, 5))
            .rejects.toThrow();
    });

    it('非本人订单 → 拒绝且不写库', async () => {
        const { svc, query } = makeEnv({ ...deliveredOrder, customer: { id: 8 } });
        await expect(svc.submit(ctx, 100, 5)).rejects.toThrow();
        expect(query).not.toHaveBeenCalled();
    });

    it('未送达 → 拒绝', async () => {
        const { svc, query } = makeEnv({
            id: 100, state: 'PaymentSettled', customer: { id: 7 },
            customFields: { hallStatus: 'open' },
        });
        await expect(svc.submit(ctx, 100, 5)).rejects.toThrow('送达后才能评价');
        expect(query).not.toHaveBeenCalled();
    });

    it('送达超过 7 天 → 拒绝', async () => {
        const { svc, query } = makeEnv({
            ...deliveredOrder,
            customFields: { deliveryStatus: 'delivered', deliveredAt: new Date(Date.now() - 8 * 86_400_000) },
        });
        await expect(svc.submit(ctx, 100, 5)).rejects.toThrow('超过 7 天');
        expect(query).not.toHaveBeenCalled();
    });

    it('评分越界 / 标签过多 → 拒绝', async () => {
        const { svc, query } = makeEnv(deliveredOrder);
        await expect(svc.submit(ctx, 100, 0)).rejects.toThrow('1-5 分');
        await expect(svc.submit(ctx, 100, 6)).rejects.toThrow('1-5 分');
        await expect(svc.submit(ctx, 100, 5, ['a', 'b', 'c', 'd', 'e', 'f'])).rejects.toThrow('最多 5 个');
        expect(query).not.toHaveBeenCalled();
    });

    it('正常提交 → INSERT ... ON CONFLICT 一单一评并返回解析后的标签', async () => {
        const { svc, query } = makeEnv(deliveredOrder);
        const row = await svc.submit(ctx, 100, 5, ['口味赞', '配送快'], '很好');
        expect(query).toHaveBeenCalledTimes(1);
        expect(String(query.mock.calls[0][0])).toContain('ON CONFLICT ("orderId")');
        expect(row).toMatchObject({ orderId: '100', rating: 5, tags: ['口味赞', '配送快'], comment: '很好' });
    });

    it('查询本单评价：未评价返回 null', async () => {
        const { svc } = makeEnv(deliveredOrder, { row: undefined });
        const q = vi.fn().mockResolvedValue([[]]);
        (svc as any).connection.rawConnection.query = q;
        await expect(svc.getByOrder(ctx, 100)).resolves.toBeNull();
    });
});
