// 纯逻辑单测：状态机（assigned 可开始 / 状态不符拒）、分成计算（100% 与 80%）、照片必传、非本骑手拒
import { describe, expect, it, vi } from 'vitest';
import { CampusDedupeService } from './campus-dedupe.service';
import { HANDOVER_CODE_TTL_MS, generateHandoverCode, isHandoverCodeExpired } from './handover-code';
import { RiderTaskService } from './rider-task.service';

/** 内存驱动去重后端（单测共享同一实例即模拟「多实例共享同一后端」） */
function memoryDedupe(): CampusDedupeService {
    return new CampusDedupeService({ rawConnection: { options: { type: 'sqlite' } } } as any);
}

function make(order: any, cfg: any = { riderCommissionRate: 100 }, feishu?: any, dedupe?: any) {
    const riderSvc = { assertApprovedRider: vi.fn().mockResolvedValue({ id: 9 }), requireApprovedRider: vi.fn().mockResolvedValue({ id: 9 }) } as any;
    const saved: any[] = [];
    // findOne 调用次序：deliver = assertOwner(查单) → getConfig(查配置)；start = assertOwner(查单)
    const repo = {
        findOne: vi.fn().mockImplementation((opts: any) =>
            opts?.where?.channelId !== undefined ? Promise.resolve(cfg) : Promise.resolve(order)),
        update: vi.fn().mockResolvedValue({}),
        save: vi.fn().mockImplementation((v: any) => {
            saved.push(v);
            // 落库后带 id（分成行 CAS 认领需要行 id）
            return Promise.resolve({ id: 501, ...v });
        }),
    };
    const rawQuery = vi.fn().mockResolvedValue([[{ id: 10 }], []]);
    const conn = {
        getRepository: () => repo,
        // deliver 原子认领（RETURNING id）：TypeORM PG query 返回 [rows, fields]
        rawConnection: { query: rawQuery },
    } as any;
    // 构造参数次序：connection / rider / credit / hall / notify / privacy / thirdParty / feishu / dedupe
    const thirdParty = { completeFirstLeg: vi.fn().mockResolvedValue(undefined) } as any;
    return { svc: new RiderTaskService(conn, riderSvc, { adjust: vi.fn().mockResolvedValue(102) } as any, { backToHall: vi.fn() } as any, { user: vi.fn() } as any, { resolve: vi.fn() } as any, thirdParty, feishu, dedupe), repo, saved, rawQuery, feishu };
}

const assigned = {
    id: 10,
    code: 'A1',
    shipping: 300,
    // 分成小费以实际收取的跑腿小费 surcharge 为准（第13轮）
    surcharges: [{ description: '跑腿小费', listPrice: 100 }],
    customFields: { deliveryStaffId: '9', deliveryStatus: 'assigned', tip: 100 },
};

describe('RiderTaskService', () => {
    it('assigned 可开始配送', async () => {
        const { svc, rawQuery } = make(assigned);
        await svc.start({ channelId: 1 } as any, 10 as any);
        expect(rawQuery).toHaveBeenCalledTimes(1);
        expect(rawQuery.mock.calls[0][0]).toContain('"customFieldsDeliverystatus"');
        // 末尾依次为 P0-6 分段计时（无 handoverAt 时等待时长/迟到归因均为 null）、P1-6 取货取证、取货时间
        expect(rawQuery.mock.calls[0][1]).toEqual(['in_progress', 10, 'assigned', '9', 'grabbed', null, null, null, null, expect.any(Date)]);
    });
    it('争议/滞留单未拍照 → 拒绝取货（P1-6）', async () => {
        const relay = { ...assigned, customFields: { ...assigned.customFields, relayStaleLevel: 2 } };
        const { svc, rawQuery } = make(relay);
        await expect(svc.start({ channelId: 1 } as any, 10 as any)).rejects.toThrow('取货需拍照存证');
        expect(rawQuery).not.toHaveBeenCalled();
    });
    it('争议单拍照取货 → 写入取货照片与时间', async () => {
        const relay = { ...assigned, customFields: { ...assigned.customFields, exceptionReportedAt: new Date() } };
        const { svc, rawQuery } = make(relay);
        await svc.start({ channelId: 1 } as any, 10 as any, undefined, ['/static/p.jpg']);
        const args = rawQuery.mock.calls[0][1];
        expect(args[7]).toBe('/static/p.jpg');
        expect(args[8]).toBeInstanceOf(Date);
        expect(args[9]).toBeInstanceOf(Date);
    });
    it('滞留 1 档（未达争议阈值）→ 不强制拍照', async () => {
        const relay = { ...assigned, customFields: { ...assigned.customFields, relayStaleLevel: 1 } };
        const { svc, rawQuery } = make(relay);
        await svc.start({ channelId: 1 } as any, 10 as any);
        expect(rawQuery.mock.calls[0][1][7]).toBeNull();
        expect(rawQuery.mock.calls[0][1][8]).toBeNull();
    });
    it('接力取货写入交接等待秒数与归因（P0-6）', async () => {
        const relay = {
            ...assigned,
            customFields: {
                ...assigned.customFields,
                handoverCode: '1234',
                handoverCodeAt: new Date(),
                // 货到 12 分钟仍未取 → 归因 handover_wait
                handoverAt: new Date(Date.now() - 12 * 60_000),
            },
        };
        const { svc, rawQuery } = make(relay);
        await svc.start({ channelId: 1 } as any, 10 as any, '1234');
        const args = rawQuery.mock.calls[0][1];
        expect(args[5]).toBeGreaterThanOrEqual(12 * 60);
        expect(args[6]).toBe('handover_wait');
    });
    it('接力单交接码正确 → 可开始配送', async () => {
        const relay = { ...assigned, customFields: { ...assigned.customFields, handoverCode: '1234' } };
        const { svc, rawQuery } = make(relay);
        await svc.start({ channelId: 1 } as any, 10 as any, '1234');
        expect(rawQuery).toHaveBeenCalledTimes(1);
        expect(rawQuery.mock.calls[0][1][0]).toBe('in_progress');
    });
    it('开始配送时订单已被取消/改派（条件写未命中）→ 拒绝', async () => {
        const { svc, rawQuery } = make(assigned);
        rawQuery.mockResolvedValueOnce([[], []]);
        await expect(svc.start({ channelId: 1 } as any, 10 as any)).rejects.toThrow('订单已被取消或改派');
    });
    it('接力单交接码错误/缺失 → 拒绝开始配送', async () => {
        const relay = { ...assigned, customFields: { ...assigned.customFields, handoverCode: '1234' } };
        const { svc } = make(relay);
        await expect(svc.start({ channelId: 1 } as any, 10 as any, '9999')).rejects.toThrow('交接码不正确');
        await expect(svc.start({ channelId: 1 } as any, 10 as any)).rejects.toThrow('交接码不正确');
    });
    it('接力单交接码超过 10 分钟 → 过期拒绝', async () => {
        const relay = {
            ...assigned,
            customFields: {
                ...assigned.customFields,
                handoverCode: '1234',
                handoverCodeAt: new Date(Date.now() - 20 * 60_000),
            },
        };
        const { svc } = make(relay);
        await expect(svc.start({ channelId: 1 } as any, 10 as any, '1234')).rejects.toThrow('交接码已过期');
    });
    it('交接码有效期边界：恰好 TTL 仍有效，TTL+1ms 过期', async () => {
        vi.useFakeTimers();
        try {
            const now = new Date('2026-11-08T02:00:00.000Z');
            vi.setSystemTime(now);
            const atTtl = {
                ...assigned,
                customFields: {
                    ...assigned.customFields,
                    handoverCode: '1234',
                    handoverCodeAt: new Date(now.getTime() - HANDOVER_CODE_TTL_MS),
                },
            };
            const c1 = make(atTtl);
            await expect(c1.svc.start({ channelId: 1 } as any, 10 as any, '1234')).resolves.toBeTruthy();

            const overTtl = {
                ...assigned,
                customFields: {
                    ...assigned.customFields,
                    handoverCode: '1234',
                    handoverCodeAt: new Date(now.getTime() - HANDOVER_CODE_TTL_MS - 1),
                },
            };
            const c2 = make(overTtl);
            await expect(c2.svc.start({ channelId: 1 } as any, 10 as any, '1234')).rejects.toThrow('交接码已过期');
        } finally {
            vi.useRealTimers();
        }
    });
    it('交接码无签发时间（历史单）→ 不按过期处理', async () => {
        const legacy = { ...assigned, customFields: { ...assigned.customFields, handoverCode: '1234' } };
        const { svc } = make(legacy);
        await expect(svc.start({ channelId: 1 } as any, 10 as any, '1234')).resolves.toBeTruthy();
    });
    it('接力单交接码连续错误 5 次 → 锁定，正确码也拒绝', async () => {
        const relay = {
            ...assigned,
            customFields: { ...assigned.customFields, handoverCode: '1234', handoverCodeAt: new Date() },
        };
        const { svc } = make(relay);
        for (let i = 0; i < 5; i++) {
            await expect(svc.start({ channelId: 1 } as any, 10 as any, '9999')).rejects.toThrow('交接码不正确');
        }
        await expect(svc.start({ channelId: 1 } as any, 10 as any, '1234')).rejects.toThrow('错误次数过多');
    });
    it('多实例共享去重：失败计数跨实例累计锁止，resetHandoverGuard 可解除', async () => {
        const relay = {
            ...assigned,
            customFields: { ...assigned.customFields, handoverCode: '1234', handoverCodeAt: new Date() },
        };
        // 两个实例共享同一去重后端，模拟飞书重试落到另一实例
        const dedupe = memoryDedupe();
        const a = make(relay, undefined, undefined, dedupe);
        const b = make(relay, undefined, undefined, dedupe);
        // A 错 3 次 + B 错 2 次 → 合计 5 次，锁止
        for (let i = 0; i < 3; i++) {
            await expect(a.svc.start({ channelId: 1 } as any, 10 as any, '9999')).rejects.toThrow('交接码不正确');
        }
        for (let i = 0; i < 2; i++) {
            await expect(b.svc.start({ channelId: 1 } as any, 10 as any, '9999')).rejects.toThrow('交接码不正确');
        }
        await expect(b.svc.start({ channelId: 1 } as any, 10 as any, '1234')).rejects.toThrow('错误次数过多');
        await expect(a.svc.start({ channelId: 1 } as any, 10 as any, '1234')).rejects.toThrow('错误次数过多');
        // 重发交接码后清理（在 A 上清理，B 也应立即解除）
        await a.svc.resetHandoverGuard(10 as any);
        await expect(b.svc.start({ channelId: 1 } as any, 10 as any, '1234')).resolves.toBeTruthy();
    });
    it('delivered 需照片且分成=配送费+小费（单条原子写终态 + 认领后入账）', async () => {
        const inProg = { ...assigned, customFields: { ...assigned.customFields, deliveryStatus: 'in_progress' } };
        const { svc, saved, rawQuery } = make(inProg, { riderCommissionRate: 100 });
        await svc.deliver({ channelId: 1 } as any, 10 as any, ['p1']);
        // 第一次：认领与终态同一条 UPDATE（delivered + hallStatus + 照片 JSON + 分成 一次落库）
        // 第二次：P1 分成行 CAS 认领（pending → crediting），认领成功才入账
        expect(rawQuery).toHaveBeenCalledTimes(2);
        expect(rawQuery.mock.calls[0][0]).toContain('"customFieldsHallstatus"');
        expect(rawQuery.mock.calls[0][1]).toEqual([
            'delivered', expect.any(Date), 'delivered', JSON.stringify(['p1']), null, 400, 10, 'in_progress',
            '9', ['grabbed'], null,
        ]);
        expect(rawQuery.mock.calls[1][0]).toContain('UPDATE rider_earning');
        expect(rawQuery.mock.calls[1][1]).toEqual(['crediting', 501, 'pending']);
        expect(saved[0].amount).toBe(400); // 300 shipping + 100 tip
    });
    it('分成落库失败（订单已送达不可重试）→ 推飞书告警人工补账', async () => {
        const inProg = { ...assigned, customFields: { ...assigned.customFields, deliveryStatus: 'in_progress' } };
        const feishu = { pushEvent: vi.fn() };
        const { svc, repo } = make(inProg, { riderCommissionRate: 100 }, feishu);
        repo.save.mockRejectedValueOnce(new Error('db down'));
        await expect(svc.deliver({ channelId: 1 } as any, 10 as any, ['p1'])).resolves.toBeTruthy();
        expect(feishu.pushEvent).toHaveBeenCalledWith(
            'alert', '骑手分成落库失败', expect.stringContaining('400'), 'A1', 'earning_persist_failed:A1',
        );
    });
    it('并发双送达/已取消 → 认领失败拒绝，不写分成（防双入账）', async () => {
        const inProg = { ...assigned, customFields: { ...assigned.customFields, deliveryStatus: 'in_progress' } };
        const { svc, saved, rawQuery } = make(inProg);
        rawQuery.mockResolvedValueOnce([[], []]);
        await expect(svc.deliver({ channelId: 1 } as any, 10 as any, ['p1'])).rejects.toThrow('订单已被取消或处理');
        expect(rawQuery.mock.calls[0][0]).toContain(`"state" <> 'Cancelled'`);
        expect(saved).toHaveLength(0);
    });
    it('分成比例 80%', async () => {
        const inProg = { ...assigned, customFields: { ...assigned.customFields, deliveryStatus: 'in_progress' } };
        const { svc, saved } = make(inProg, { riderCommissionRate: 80 });
        await svc.deliver({ channelId: 1 } as any, 10 as any, ['p1']);
        expect(saved[0].amount).toBe(320);
    });
    it('P3-1 骑手激励：高峰时段奖计入分成并落 bonus/bonusNote', async () => {
        const inProg = { ...assigned, customFields: { ...assigned.customFields, deliveryStatus: 'in_progress' } };
        const { svc, saved, rawQuery } = make(inProg, {
            riderCommissionRate: 100,
            riderIncentive: {
                enabled: true,
                peak: { windows: [{ start: '00:00', end: '23:59' }], bonusPerOrder: 100 },
            },
        });
        // 第 1 次：当日完成单数统计；第 2 次：送达终态 CAS；第 3 次：分成行认领
        rawQuery.mockResolvedValueOnce([[{ c: 0 }], []]);
        await svc.deliver({ channelId: 1 } as any, 10 as any, ['p1']);
        expect(rawQuery).toHaveBeenCalledTimes(3);
        expect(String(rawQuery.mock.calls[0][0])).toContain('count(*)::int');
        expect(saved[0].amount).toBe(500); // 400 基础 + 100 高峰奖
        expect(saved[0].bonus).toBe(100);
        expect(saved[0].bonusNote).toContain('高峰时段奖');
    });
    it('小费未实际收取（无 surcharge）→ 分成只按运费计，tip 记 0（防分成虚高）', async () => {
        // customFields.tip=100 但小费 surcharge 未落库（errand 写入失败）：不得按 cf.tip 多发分成
        const inProg = {
            ...assigned,
            surcharges: [],
            customFields: { ...assigned.customFields, deliveryStatus: 'in_progress' },
        };
        const { svc, saved } = make(inProg, { riderCommissionRate: 100 });
        await svc.deliver({ channelId: 1 } as any, 10 as any, ['p1']);
        expect(saved[0].amount).toBe(300);
        expect(saved[0].tip).toBe(0);
    });
    it('无照片拒单', async () => {
        const inProg = { ...assigned, customFields: { ...assigned.customFields, deliveryStatus: 'in_progress' } };
        const { svc } = make(inProg);
        await expect(svc.deliver({ channelId: 1 } as any, 10 as any, [])).rejects.toThrow('送达需至少一张照片');
    });
    it('非本骑手拒', async () => {
        const other = { ...assigned, customFields: { deliveryStaffId: '8', deliveryStatus: 'assigned' } };
        const { svc } = make(other);
        await expect(svc.start({ channelId: 1 } as any, 10 as any)).rejects.toThrow();
    });
    it('0 分成单（0 运费 0 小费）不入账不写 earning 且不抛错', async () => {
        const zero = { id: 11, code: 'A2', shipping: 0, customFields: { deliveryStaffId: '9', deliveryStatus: 'in_progress', tip: 0 } };
        const { svc, saved } = make(zero, { riderCommissionRate: 80 });
        const order = await svc.deliver({ channelId: 1 } as any, 11 as any, ['p1']);
        expect(order).toBeTruthy();
        expect(saved).toHaveLength(0); // 未写 RiderEarning
    });
    it('有运费但分成 0（rate=0）也跳过入账（0 金额 pending 会触发余额端口报错）', async () => {
        const inProg = { ...assigned, customFields: { ...assigned.customFields, deliveryStatus: 'in_progress' } };
        const { svc, saved } = make(inProg, { riderCommissionRate: 0 });
        await svc.deliver({ channelId: 1 } as any, 10 as any, ['p1']);
        expect(saved).toHaveLength(0);
    });
    it('大厅阶段（尚无 deliveryStatus）也可催单', async () => {
        const hallOrder = {
            id: 12, code: 'A3', shipping: 0,
            customFields: { hallStatus: 'open' },
            customer: { user: { id: 5 } },
        };
        const { svc, repo } = make(hallOrder);
        await svc.urgeOrder({ channelId: 1, activeUserId: 5 } as any, 12 as any);
        expect(repo.update).toHaveBeenCalledWith(12, expect.objectContaining({
            customFields: expect.objectContaining({ urged: true }),
        }));
    });
    it('已送达终态 → 拒绝催单', async () => {
        const done = {
            id: 13, code: 'A4', shipping: 0,
            customFields: { hallStatus: 'delivered', deliveryStatus: 'delivered' },
            customer: { user: { id: 5 } },
        };
        const { svc } = make(done);
        await expect(svc.urgeOrder({ channelId: 1, activeUserId: 5 } as any, 13 as any)).rejects.toThrow('当前状态无需催单');
    });
    it('非配送中状态（已送达）上报异常 → 拒绝', async () => {
        const done = { ...assigned, customFields: { ...assigned.customFields, deliveryStatus: 'delivered' } };
        const { svc } = make(done);
        await expect(svc.reportException({ channelId: 1 } as any, 10 as any, 'food_spilled', ['p1']))
            .rejects.toThrow('当前状态不允许上报异常');
    });
    it('配送中上报异常 → 条件写 exception（含骑手归属与未取消守卫）', async () => {
        const inProg = { ...assigned, customFields: { ...assigned.customFields, deliveryStatus: 'in_progress' } };
        const { svc, rawQuery } = make(inProg);
        await svc.reportException({ channelId: 1 } as any, 10 as any, 'food_spilled', ['p1'], '洒漏');
        expect(rawQuery).toHaveBeenCalledTimes(1);
        const [sql, params] = rawQuery.mock.calls[0];
        expect(sql).toContain('"customFieldsExceptiontype"');
        expect(sql).toContain(`"state" <> 'Cancelled'`);
        expect(params).toEqual([
            'exception', 'food_spilled', JSON.stringify(['p1']), '洒漏', expect.any(Date), 10, ['assigned', 'in_progress'], '9',
        ]);
    });
    it('上报异常时订单已被取消/改派（条件写未命中）→ 拒绝', async () => {
        const inProg = { ...assigned, customFields: { ...assigned.customFields, deliveryStatus: 'in_progress' } };
        const { svc, rawQuery } = make(inProg);
        rawQuery.mockResolvedValueOnce([[], []]);
        await expect(svc.reportException({ channelId: 1 } as any, 10 as any, 'food_spilled', ['p1']))
            .rejects.toThrow('订单已被取消或改派');
    });
    it('P1-6 交接争议类型 handover_lost/handover_wrong 可上报，未知类型拒绝', async () => {
        const inProg = { ...assigned, customFields: { ...assigned.customFields, deliveryStatus: 'in_progress' } };
        const { svc, rawQuery } = make(inProg);
        await svc.reportException({ channelId: 1 } as any, 10 as any, 'handover_lost', ['p1'], '交接点丢餐');
        expect(rawQuery.mock.calls[0][1][1]).toBe('handover_lost');
        await svc.reportException({ channelId: 1 } as any, 10 as any, 'handover_wrong', ['p1'], '错拿他单');
        expect(rawQuery.mock.calls[1][1][1]).toBe('handover_wrong');
        await expect(svc.reportException({ channelId: 1 } as any, 10 as any, 'hack_type', ['p1']))
            .rejects.toThrow('异常类型不合法');
    });
});

describe('RiderTaskService.batchStart（P1-3 同交接点批量取货）', () => {
    const base = (id: number, point: string, code = '1234') => ({
        id,
        code: `A${id}`,
        shipping: 300,
        surcharges: [],
        customFields: {
            deliveryStaffId: '9',
            deliveryStatus: 'assigned',
            handoverPointName: point,
            handoverCode: code,
            handoverCodeAt: new Date(),
        },
    });
    function makeBatch(orders: any[]) {
        const riderSvc = { assertApprovedRider: vi.fn().mockResolvedValue({ id: 9 }), requireApprovedRider: vi.fn().mockResolvedValue({ id: 9 }) };
        const repo = {
            findOne: vi.fn().mockImplementation((opts: any) => {
                const id = Number(opts?.where?.id);
                return Promise.resolve(orders.find(o => Number(o.id) === id) ?? null);
            }),
            update: vi.fn().mockResolvedValue({}),
            save: vi.fn(),
        };
        const rawQuery = vi.fn().mockResolvedValue([[{ id: 1 }], []]);
        const conn = { getRepository: () => repo, rawConnection: { query: rawQuery } } as any;
        const svc = new RiderTaskService(
            conn,
            riderSvc as any,
            {} as any,
            {} as any,
            {} as any,
            {} as any,
            {} as any,
        );
        return { svc, rawQuery };
    }
    const ctx = { channelId: 1 } as any;

    it('同交接点多单 → 逐单校验交接码并全部开始取货', async () => {
        const { svc, rawQuery } = makeBatch([base(1, '东门'), base(2, '东门')]);
        const res = await svc.batchStart(ctx, [
            { orderId: 1 as any, code: '1234' },
            { orderId: 2 as any, code: '1234' },
        ]);
        expect(res.map(r => r.ok)).toEqual([true, true]);
        expect(rawQuery).toHaveBeenCalledTimes(2);
    });

    it('某单交接码错误 → 该单失败，其余单不受影响', async () => {
        const { svc } = makeBatch([base(1, '东门'), base(2, '东门', '5678')]);
        const res = await svc.batchStart(ctx, [
            { orderId: 1 as any, code: '1234' },
            { orderId: 2 as any, code: '0000' },
        ]);
        expect(res[0].ok).toBe(true);
        expect(res[1].ok).toBe(false);
        expect(res[1].message).toContain('交接码不正确');
    });

    it('跨交接点批量 → 整批拒绝', async () => {
        const { svc } = makeBatch([base(1, '东门'), base(2, '西门')]);
        await expect(svc.batchStart(ctx, [
            { orderId: 1 as any, code: '1234' },
            { orderId: 2 as any, code: '1234' },
        ])).rejects.toThrow('仅支持同一交接点');
    });

    it('空批次/超过 10 单 → 拒绝', async () => {
        const { svc } = makeBatch([base(1, '东门')]);
        await expect(svc.batchStart(ctx, [])).rejects.toThrow('请选择');
        await expect(svc.batchStart(ctx, Array.from({ length: 11 }, () => ({ orderId: 1 as any }))))
            .rejects.toThrow('最多批量取货 10 单');
    });

    it('P1-6 批量取货遇争议单：缺照片的单失败，普通单照常成功', async () => {
        const disputed = base(2, '东门');
        disputed.customFields = { ...disputed.customFields, relayStaleLevel: 2 };
        const { svc } = makeBatch([base(1, '东门'), disputed]);
        const res = await svc.batchStart(ctx, [
            { orderId: 1 as any, code: '1234' },
            { orderId: 2 as any, code: '1234' },
        ]);
        expect(res[0].ok).toBe(true);
        expect(res[1].ok).toBe(false);
        expect(res[1].message).toContain('取货需拍照存证');
    });
});

describe('RiderTaskService.orderRider 接力动态 ETA（P1-5）', () => {
    function makeRiderEnv(cf: any) {
        const conn = {
            getRepository: (_ctx: any, ent: any) => {
                const name = ent?.name;
                if (name === 'Customer') {
                    return { findOne: vi.fn().mockResolvedValue({ id: 9, customFields: { riderRealName: '张骑手', riderCredit: 98 } }) };
                }
                if (name === 'CampusBuilding') {
                    return { findOne: vi.fn().mockResolvedValue({ id: 3, name: '1号楼', detail: '东侧', lat: 30.001, lng: 120.001 }) };
                }
                return {
                    findOne: vi.fn().mockResolvedValue({
                        id: 10, code: 'A1', customer: { user: { id: 7 } }, customFields: cf,
                    }),
                };
            },
        } as any;
        return new RiderTaskService(conn, {} as any, {} as any, {} as any, {} as any, {} as any, {} as any);
    }
    const ctx = { channelId: 1, activeUserId: 7 } as any;

    it('已派单未取货：里程含「骑手→交接点 + 交接点→楼栋」，ETA 加交接等待', async () => {
        const svc = makeRiderEnv({
            deliveryStaffId: '9',
            deliveryStatus: 'assigned',
            fulfillmentRoute: 'R1',
            buildingId: '3',
            riderLat: 30.000,
            riderLng: 120.000,
            handoverPointLat: 30.0005,
            handoverPointLng: 120.0005,
        });
        const res: any = await svc.orderRider(ctx, 10 as any);
        expect(res.relayStage).toBe('to_handover');
        expect(res.distanceMeters).toBeGreaterThan(100);
        // 140m / 4.2m/s ≈ 1min + 3min 交接等待
        expect(res.etaMinutes).toBeGreaterThanOrEqual(4);
    });

    it('已取货 → 直接按骑手到楼栋计算，stage=to_user', async () => {
        const svc = makeRiderEnv({
            deliveryStaffId: '9',
            deliveryStatus: 'in_progress',
            fulfillmentRoute: 'R1',
            pickedUpAt: new Date(),
            buildingId: '3',
            riderLat: 30.000,
            riderLng: 120.000,
            handoverPointLat: 30.0005,
            handoverPointLng: 120.0005,
        });
        const res: any = await svc.orderRider(ctx, 10 as any);
        expect(res.relayStage).toBe('to_user');
    });

    it('缺交接点快照坐标 → 退化为骑手→楼栋 ETA（stage=to_user）', async () => {
        const svc = makeRiderEnv({
            deliveryStaffId: '9',
            deliveryStatus: 'assigned',
            fulfillmentRoute: 'R2',
            buildingId: '3',
            riderLat: 30.000,
            riderLng: 120.000,
        });
        const res: any = await svc.orderRider(ctx, 10 as any);
        expect(res.relayStage).toBe('to_user');
        expect(res.etaMinutes).toBeGreaterThan(0);
        expect(res.distanceMeters).toBeGreaterThan(100);
    });
});

describe('handover-code 共享规则（A2/A3）', () => {
    it('generateHandoverCode：始终是 4 位数字（1000–9999）', () => {
        const lo = vi.spyOn(Math, 'random').mockReturnValue(0);
        try {
            expect(generateHandoverCode()).toBe('1000');
        } finally {
            lo.mockRestore();
        }
        const hi = vi.spyOn(Math, 'random').mockReturnValue(0.999999);
        try {
            const code = generateHandoverCode();
            expect(code).toMatch(/^\d{4}$/);
            expect(Number(code)).toBeLessThanOrEqual(9999);
        } finally {
            hi.mockRestore();
        }
    });

    it('isHandoverCodeExpired：支持 Date / 毫秒数 / ISO 字符串，无时间戳不过期', () => {
        const t = new Date('2026-11-08T02:00:00.000Z');
        expect(isHandoverCodeExpired(null, t.getTime() + 60_000)).toBe(false);
        expect(isHandoverCodeExpired(undefined, t.getTime() + 60_000)).toBe(false);
        expect(isHandoverCodeExpired(t, t.getTime() + 60_000)).toBe(false);
        expect(isHandoverCodeExpired(t.toISOString(), t.getTime() + 60_000)).toBe(false);
        expect(isHandoverCodeExpired(t.getTime(), t.getTime() + 60_000)).toBe(false);
        expect(isHandoverCodeExpired(t, t.getTime() + HANDOVER_CODE_TTL_MS)).toBe(false);
        expect(isHandoverCodeExpired(t, t.getTime() + HANDOVER_CODE_TTL_MS + 1)).toBe(true);
        expect(isHandoverCodeExpired(t.toISOString(), t.getTime() + HANDOVER_CODE_TTL_MS + 1)).toBe(true);
    });
});

describe('RiderTaskService A3：骑手重发交接码', () => {
    const relay = {
        ...assigned,
        customFields: {
            ...assigned.customFields,
            handoverCode: '1234',
            handoverCodeAt: new Date(Date.now() - 20 * 60_000),
        },
    };

    it('已派单未取餐：生成新码，单条 CAS UPDATE 覆盖旧码（旧码即刻失效）', async () => {
        const rand = vi.spyOn(Math, 'random').mockReturnValue(0.5);
        try {
            const dedupe = { incr: vi.fn().mockResolvedValue(1), del: vi.fn().mockResolvedValue(undefined) };
            const { svc, rawQuery } = make(relay, undefined, undefined, dedupe);
            await expect(svc.resendHandoverCode({ channelId: 1 } as any, 10 as any)).resolves.toBe('5500');
            const call = rawQuery.mock.calls[0];
            expect(call[0]).toContain('"customFieldsHandovercode"');
            expect(call[0]).toContain('"customFieldsHandovercodeat"');
            expect(call[0]).toContain('RETURNING id');
            expect(call[1]).toEqual(['5500', expect.any(Date), 10, 'assigned', '9', 'grabbed']);
            expect(dedupe.incr).toHaveBeenCalledWith(
                'handover_rider_resend:10',
                RiderTaskService.HANDOVER_RIDER_RESEND_MS,
            );
        } finally {
            rand.mockRestore();
        }
    });

    it('同单 3 分钟内再次重发 → 限频拒绝，且不写库', async () => {
        const dedupe = { incr: vi.fn().mockResolvedValue(2), del: vi.fn() };
        const { svc, rawQuery } = make(relay, undefined, undefined, dedupe);
        await expect(svc.resendHandoverCode({ channelId: 1 } as any, 10 as any)).rejects.toThrow('3 分钟后再试');
        expect(rawQuery).not.toHaveBeenCalled();
    });

    it('未注入 dedupe：进程内 3 分钟限频（过窗口后可再发）', async () => {
        vi.useFakeTimers();
        try {
            vi.setSystemTime(new Date('2026-11-08T02:00:00.000Z'));
            const { svc } = make(relay);
            await expect(svc.resendHandoverCode({ channelId: 1 } as any, 10 as any)).resolves.toMatch(/^\d{4}$/);
            await expect(svc.resendHandoverCode({ channelId: 1 } as any, 10 as any)).rejects.toThrow('3 分钟后再试');
            vi.setSystemTime(new Date('2026-11-08T02:03:00.000Z'));
            await expect(svc.resendHandoverCode({ channelId: 1 } as any, 10 as any)).resolves.toMatch(/^\d{4}$/);
        } finally {
            vi.useRealTimers();
        }
    });

    it('非接力单（无交接码）→ 拒绝重发', async () => {
        const dedupe = { incr: vi.fn(), del: vi.fn() };
        const { svc } = make(assigned, undefined, undefined, dedupe);
        await expect(svc.resendHandoverCode({ channelId: 1 } as any, 10 as any)).rejects.toThrow('无需交接码');
        expect(dedupe.incr).not.toHaveBeenCalled();
    });

    it('状态已变（CAS 未命中：已取餐/取消/改派）→ 拒绝并释放限频窗口', async () => {
        const dedupe = { incr: vi.fn().mockResolvedValue(1), del: vi.fn().mockResolvedValue(undefined) };
        const { svc, rawQuery } = make(relay, undefined, undefined, dedupe);
        rawQuery.mockResolvedValueOnce([[], []]);
        await expect(svc.resendHandoverCode({ channelId: 1 } as any, 10 as any)).rejects.toThrow('无法重发交接码');
        expect(dedupe.del).toHaveBeenCalledWith('handover_rider_resend:10');
    });

    it('非本单骑手 → 403（归属校验先于限频）', async () => {
        const other = { ...relay, customFields: { ...relay.customFields, deliveryStaffId: '8' } };
        const dedupe = { incr: vi.fn(), del: vi.fn() };
        const { svc } = make(other, undefined, undefined, dedupe);
        await expect(svc.resendHandoverCode({ channelId: 1 } as any, 10 as any)).rejects.toThrow();
        expect(dedupe.incr).not.toHaveBeenCalled();
    });

    it('myTasks：缺 seq 且 ≥2 在途单时规划一次并回写，按取送序号排序', async () => {
        const o1 = { id: 1, customFields: { deliveryStatus: 'assigned' } };
        const o2 = { id: 2, customFields: { deliveryStatus: 'in_progress' } };
        const qb: any = {};
        for (const m of ['leftJoin', 'leftJoinAndSelect', 'where', 'andWhere', 'orderBy', 'addOrderBy']) {
            qb[m] = vi.fn(() => qb);
        }
        qb.getMany = vi.fn().mockResolvedValue([o1, o2]);
        const conn: any = { getRepository: () => ({ createQueryBuilder: () => qb }) };
        const riderSvc: any = { assertApprovedRider: vi.fn().mockResolvedValue({ id: 9 }), requireApprovedRider: vi.fn().mockResolvedValue({ id: 9 }) };
        const routePlan: any = { planForRider: vi.fn().mockResolvedValue({ stops: [] }) };
        const svc = new RiderTaskService(
            conn, riderSvc, {} as any, {} as any, {} as any, {} as any, {} as any,
            undefined, undefined, undefined, undefined, routePlan,
        );

        const list = await svc.myTasks({ channelId: 1 } as any);
        expect(list).toHaveLength(2);
        expect(routePlan.planForRider).toHaveBeenCalledTimes(1);
        expect(routePlan.planForRider.mock.calls[0][1]).toEqual({ orderIds: [1, 2] });
        const orderSql = [...qb.orderBy.mock.calls, ...qb.addOrderBy.mock.calls]
            .map((c: any[]) => String(c[0])).join('\n');
        expect(orderSql).toContain('pickupSeq');
        expect(orderSql).toContain('dropoffSeq');

        // 60s 限频：同一实例再次进入不重复规划（避免轮询打导航/地图接口）
        await svc.myTasks({ channelId: 1 } as any);
        expect(routePlan.planForRider).toHaveBeenCalledTimes(1);
    });
});
