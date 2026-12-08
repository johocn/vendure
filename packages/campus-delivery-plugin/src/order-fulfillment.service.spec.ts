import { describe, expect, it } from 'vitest';
import {
    buildFulfillmentTimeline,
    deriveStatusKey,
    FULFILLMENT_STATUS_TEXT,
} from './order-fulfillment.service';

describe('deriveStatusKey', () => {
    it('取消单最高优先级', () => {
        expect(deriveStatusKey('Cancelled', { hallStatus: 'grabbed', deliveryStatus: 'in_progress' }, 'R1')).toBe('cancelled');
    });

    it('未支付（Created/AddingItems/ArrangingPayment）→ pending_payment', () => {
        expect(deriveStatusKey('ArrangingPayment', { hallStatus: 'pending_merchant' }, 'R3')).toBe('pending_payment');
        expect(deriveStatusKey('AddingItems', {}, 'R3')).toBe('pending_payment');
    });

    it('deliveredAt / deliveryStatus=delivered / order.state=Delivered 均判定已送达', () => {
        expect(deriveStatusKey('PaymentSettled', { deliveredAt: new Date() }, 'R3')).toBe('delivered');
        expect(deriveStatusKey('PaymentSettled', { deliveryStatus: 'delivered' }, 'R1')).toBe('delivered');
        expect(deriveStatusKey('Delivered', {}, 'R3')).toBe('delivered');
    });

    it('R2 外部快递 delivered 仅代表第一段到交接点，仍需接力', () => {
        expect(
            deriveStatusKey('PaymentSettled', { hallStatus: 'third_party', thirdPartyState: 'delivered' }, 'R2'),
        ).toBe('handover');
    });

    it('R3 外部快递 delivered 视为送达', () => {
        expect(
            deriveStatusKey('PaymentSettled', { hallStatus: 'third_party', thirdPartyState: 'delivered' }, 'R3'),
        ).toBe('delivered');
    });

    it('异常：未处置 vs 已处置终态', () => {
        expect(deriveStatusKey('PaymentSettled', { deliveryStatus: 'exception' }, 'R3')).toBe('exception');
        expect(
            deriveStatusKey('PaymentSettled', { deliveryStatus: 'exception', hallStatus: 'exception_final' }, 'R3'),
        ).toBe('exception_done');
    });

    it('无骑手终态', () => {
        expect(deriveStatusKey('PaymentSettled', { hallStatus: 'no_rider_final' }, 'R3')).toBe('no_rider');
    });

    it('预约单 / 待商家接单 / 商家已接单', () => {
        expect(deriveStatusKey('PaymentSettled', { hallStatus: 'scheduled' }, 'R1')).toBe('scheduled');
        expect(deriveStatusKey('PaymentSettled', { hallStatus: 'pending_merchant' }, 'R1')).toBe('pending_merchant');
        expect(deriveStatusKey('PaymentSettled', { hallStatus: 'accepted' }, 'R1')).toBe('merchant_accepted');
    });

    it('R1/R2 已到交接点且未有骑手 → handover', () => {
        expect(
            deriveStatusKey('PaymentSettled', { hallStatus: 'open', handoverAt: new Date() }, 'R1'),
        ).toBe('handover');
        expect(deriveStatusKey('PaymentSettled', { hallStatus: 'open' }, 'R1')).toBe('pending_rider');
    });

    it('骑手指派 / 取货配送 / 已送达', () => {
        expect(deriveStatusKey('PaymentSettled', { hallStatus: 'grabbed', deliveryStatus: 'assigned' }, 'R3')).toBe('rider_assigned');
        expect(deriveStatusKey('PaymentSettled', { deliveryStatus: 'in_progress' }, 'R3')).toBe('delivering');
        expect(deriveStatusKey('PaymentSettled', { deliveryStatus: 'delivered' }, 'R3')).toBe('delivered');
    });

    it('已支付但尚未入厅 → paid', () => {
        expect(deriveStatusKey('PaymentSettled', {}, 'R3')).toBe('paid');
    });

    it('所有状态都有中文文案', () => {
        for (const key of [
            'cancelled', 'pending_payment', 'paid', 'pending_merchant', 'merchant_accepted', 'scheduled',
            'third_party_pending', 'leg1_delivering', 'handover', 'pending_rider', 'rider_assigned',
            'picked_up', 'delivering', 'delivered', 'exception', 'exception_done', 'no_rider',
        ]) {
            expect(FULFILLMENT_STATUS_TEXT[key]).toBeTruthy();
        }
    });
});

describe('buildFulfillmentTimeline', () => {
    const orderState = 'PaymentSettled';
    const createdAt = new Date('2026-12-09T10:00:00Z');

    it('R1 接力单包含两段节点', () => {
        const timeline = buildFulfillmentTimeline({
            orderState,
            cf: { hallStatus: 'grabbed', deliveryStatus: 'in_progress', handoverAt: new Date(), pickedUpAt: new Date() },
            route: 'R1',
            statusKey: 'delivering',
            createdAt,
        });
        const keys = timeline.map(n => n.key);
        expect(keys).toEqual(['placed', 'paid', 'merchant_accept', 'leg1_arrive', 'handover', 'delivering', 'delivered']);
        expect(timeline.find(n => n.key === 'delivering')?.active).toBe(true);
        expect(timeline.find(n => n.key === 'delivered')?.done).toBe(false);
    });

    it('R3 单段节点：骑手接单 → 取货 → 配送中 → 已送达', () => {
        const timeline = buildFulfillmentTimeline({
            orderState,
            cf: { hallStatus: 'grabbed', deliveryStatus: 'assigned' },
            route: 'R3',
            statusKey: 'rider_assigned',
            createdAt,
        });
        expect(timeline.map(n => n.key)).toEqual([
            'placed', 'paid', 'merchant_accept', 'rider_assign', 'rider_pickup', 'delivering', 'delivered',
        ]);
        // 已接单节点 done，当前应高亮下一节点（等待取货）
        expect(timeline.find(n => n.key === 'rider_pickup')?.active).toBe(true);
    });

    it('待支付时支付节点高亮', () => {
        const timeline = buildFulfillmentTimeline({
            orderState: 'ArrangingPayment',
            cf: {},
            route: 'R3',
            statusKey: 'pending_payment',
            createdAt,
        });
        expect(timeline.find(n => n.key === 'paid')?.active).toBe(true);
        expect(timeline.find(n => n.key === 'merchant_accept')?.done).toBe(false);
    });

    it('已送达时全部节点完成且无进行中节点', () => {
        const timeline = buildFulfillmentTimeline({
            orderState: 'Delivered',
            cf: { deliveryStatus: 'delivered', deliveredAt: new Date() },
            route: 'R3',
            statusKey: 'delivered',
            createdAt,
        });
        expect(timeline.every(n => n.done)).toBe(true);
        expect(timeline.some(n => n.active)).toBe(false);
    });
});
