import 'reflect-metadata';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@vendure/cjk-plugin/lib/src/payment/payment-config', () => ({
    getPaymentOverride: vi.fn().mockReturnValue(null),
}));

import { WechatpayService } from './wechatpay.service';

/**
 * 已取消订单补退款（refundCancelledOrder）：
 * 生产实况 2X9CU1QMRC3ABU9K —— 取消时 payment 已被置 Cancelled，
 * 微信扣款成功回调随后才到，钱既不结算也不退。
 */
describe('refundCancelledOrder 幂等补退款', () => {
    beforeEach(() => vi.clearAllMocks());

    function makeService(opts: {
        order?: any;
        refundedSum?: number;
        existingRefund?: any;
        refundImpl?: (...args: any[]) => Promise<any>;
    } = {}) {
        const metadataUpdates: any[] = [];
        const orderService = {
            findOneByCode: vi.fn().mockResolvedValue(opts.order ?? null),
        };
        const connection = {
            getRepository: vi.fn((_ctx: any, entity: any) => {
                if (entity?.name === 'Refund') {
                    return {
                        createQueryBuilder: () => {
                            const qb: any = {
                                select: () => qb,
                                where: () => qb,
                                andWhere: () => qb,
                                getRawOne: async () => ({ sum: String(opts.refundedSum ?? 0) }),
                            };
                            return qb;
                        },
                    };
                }
                if (entity?.name === 'Payment') {
                    return {
                        update: vi.fn(async (_id: any, patch: any) => {
                            metadataUpdates.push(patch);
                        }),
                    };
                }
                return { find: vi.fn().mockResolvedValue([]), findOne: vi.fn().mockResolvedValue(null) };
            }),
        };
        const svc = new WechatpayService(
            {} as any,
            {} as any,
            {} as any,
            connection as any,
            {} as any,
            orderService as any,
        );
        vi.spyOn(svc, 'findBareRefund').mockResolvedValue(opts.existingRefund ?? null);
        const refundSpy = vi
            .spyOn(svc, 'refundBarePayment')
            .mockImplementation(
                opts.refundImpl ??
                    (async () => ({ refundId: 'RID1', outRefundNo: 'AUTO-ORD1', status: 'SUCCESS' })),
            );
        return { svc, orderService, refundSpy, metadataUpdates };
    }

    const ctx = { channelId: 7 } as any;

    it('非微信支付订单：返回 no_need，不调用退款', async () => {
        const { svc, refundSpy } = makeService({
            order: { code: 'ORD1', payments: [{ id: 1, state: 'Settled', amount: 300, method: 'cash-on-delivery' }] },
        });
        const r = await svc.refundCancelledOrder(ctx, 'ORD1');
        expect(r.status).toBe('no_need');
        expect(refundSpy).not.toHaveBeenCalled();
    });

    it('已全额退款（refund 表已满额）：返回 already，不重复退', async () => {
        const { svc, refundSpy } = makeService({
            order: { code: 'ORD1', payments: [{ id: 87, state: 'Cancelled', amount: 300, method: 'wechatpay-jsapi' }] },
            refundedSum: 300,
        });
        const r = await svc.refundCancelledOrder(ctx, 'ORD1');
        expect(r.status).toBe('already');
        expect(refundSpy).not.toHaveBeenCalled();
    });

    it('微信侧同编号退款已存在：直接返回受理态，不重发', async () => {
        const { svc, refundSpy } = makeService({
            order: { code: 'ORD1', payments: [{ id: 87, state: 'Cancelled', amount: 300, method: 'wechatpay-jsapi' }] },
            existingRefund: { refundId: 'RID9', outRefundNo: 'AUTO-ORD1', status: 'PROCESSING' },
        });
        const r = await svc.refundCancelledOrder(ctx, 'ORD1');
        expect(r.status).toBe('processing');
        expect(r.refundId).toBe('RID9');
        expect(refundSpy).not.toHaveBeenCalled();
    });

    it('未退款过：按 AUTO-订单号 发起退款，金额取支付金额并落 metadata 标记', async () => {
        const { svc, refundSpy, metadataUpdates } = makeService({
            order: { code: 'ORD1', payments: [{ id: 87, state: 'Cancelled', amount: 300, method: 'wechatpay-jsapi' }] },
        });
        const r = await svc.refundCancelledOrder(ctx, 'ORD1');
        expect(r.status).toBe('success');
        expect(refundSpy).toHaveBeenCalledWith(
            ctx,
            expect.objectContaining({ outTradeNo: 'ORD1', outRefundNo: 'AUTO-ORD1', refund: 300, total: 300 }),
        );
        expect(metadataUpdates[0].metadata.wechatRefund).toEqual(
            expect.objectContaining({ outRefundNo: 'AUTO-ORD1', status: 'success', amount: 300 }),
        );
    });

    it('回调金额大于支付记录金额：退款额以支付金额为上限', async () => {
        const { svc, refundSpy } = makeService({
            order: { code: 'ORD1', payments: [{ id: 87, state: 'Cancelled', amount: 300, method: 'wechatpay-jsapi' }] },
        });
        await svc.refundCancelledOrder(ctx, 'ORD1', { amount: 500 });
        expect(refundSpy).toHaveBeenCalledWith(ctx, expect.objectContaining({ refund: 300, total: 300 }));
    });

    it('微信报订单未支付：视为无需退款（no_need）', async () => {
        const { svc } = makeService({
            order: { code: 'ORD1', payments: [{ id: 87, state: 'Cancelled', amount: 300, method: 'wechatpay-jsapi' }] },
            refundImpl: async () => {
                throw new Error('微信退款发起失败(status=404): {"code":"ORDERNOTEXIST","message":"订单不存在"}');
            },
        });
        const r = await svc.refundCancelledOrder(ctx, 'ORD1');
        expect(r.status).toBe('no_need');
    });

    it('微信临时故障：返回 failed（回调侧据此 500 让微信重投）', async () => {
        const { svc } = makeService({
            order: { code: 'ORD1', payments: [{ id: 87, state: 'Cancelled', amount: 300, method: 'wechatpay-jsapi' }] },
            refundImpl: async () => {
                throw new Error('socket hang up');
            },
        });
        const r = await svc.refundCancelledOrder(ctx, 'ORD1');
        expect(r.status).toBe('failed');
    });
});
