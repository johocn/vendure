import 'reflect-metadata';
import { describe, it, expect, vi } from 'vitest';
import { Permission } from '@vendure/core';
import { assertPaymentProfileGlobalPermissions } from './payment-profile.service';

vi.mock('./payment-profile.entity', () => ({ PaymentProfile: class PaymentProfile {} }));
vi.mock('./payment-profile-method.entity', () => ({ PaymentProfileMethod: class PaymentProfileMethod {} }));

const uctx = (opts: { isSuper?: boolean } = {}) =>
    ({
        userHasPermissions: (p: Permission[]) =>
            opts.isSuper ? true : (p as string[]).includes('?none?'),
    }) as any;
const prof = (p: Partial<{ isGlobal: boolean }>) => p as any;
const input = (p: Partial<{ isGlobal?: boolean }>) => p as any;

describe('assertPaymentProfileGlobalPermissions', () => {
    it('非超管 create isGlobal=true -> throw', () => {
        let ok = false;
        try {
            assertPaymentProfileGlobalPermissions(
                uctx(),
                'create',
                undefined,
                input({ isGlobal: true }),
                prof({ isGlobal: false }),
            );
        } catch (e: any) {
            ok = /仅超级管理员可创建全局档案/.test(e.message);
        }
        expect(ok).toBe(true);
    });

    it('超管 create isGlobal=true -> 不抛', () => {
        expect(() =>
            assertPaymentProfileGlobalPermissions(
                uctx({ isSuper: true }),
                'create',
                undefined,
                input({ isGlobal: true }),
                prof({ isGlobal: false }),
            ),
        ).not.toThrow();
    });

    it('非超管 update 改 isGlobal -> throw', () => {
        let msg = '';
        try {
            assertPaymentProfileGlobalPermissions(
                uctx(),
                'update',
                prof({ isGlobal: false }),
                input({ isGlobal: true }),
                prof({ isGlobal: false }),
            );
        } catch (e: any) {
            msg = e.message;
        }
        expect(msg).toMatch(/仅超级管理员可修改全局属性/);
    });

    it('超管 update 全局→租户 / 租户→全局 -> 通过', () => {
        expect(() =>
            assertPaymentProfileGlobalPermissions(
                uctx({ isSuper: true }),
                'update',
                prof({ isGlobal: true }),
                input({ isGlobal: false }),
                prof({ isGlobal: true }),
            ),
        ).not.toThrow();
        expect(() =>
            assertPaymentProfileGlobalPermissions(
                uctx({ isSuper: true }),
                'update',
                prof({ isGlobal: false }),
                input({ isGlobal: true }),
                prof({ isGlobal: false }),
            ),
        ).not.toThrow();
    });

    it('非超管 delete 全局档案 -> throw；超管 -> 通过', () => {
        let msg = '';
        try {
            assertPaymentProfileGlobalPermissions(
                uctx(),
                'delete',
                prof({ isGlobal: true }),
                undefined,
                prof({ isGlobal: true }),
            );
        } catch (e: any) {
            msg = e.message;
        }
        expect(msg).toMatch(/仅超级管理员可删除全局档案/);
        expect(() =>
            assertPaymentProfileGlobalPermissions(
                uctx({ isSuper: true }),
                'delete',
                prof({ isGlobal: true }),
                undefined,
                prof({ isGlobal: true }),
            ),
        ).not.toThrow();
    });
});
