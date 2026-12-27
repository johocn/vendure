import { Args, Query, Resolver } from '@nestjs/graphql';
import { Ctx, ID, RequestContext } from '@vendure/core';
import { PaymentProfileService } from './payment-profile.service';

@Resolver()
export class PaymentProfileShopResolver {
    constructor(private service: PaymentProfileService) {}

    @Query()
    async eligiblePaymentMethodsByProfile(
        @Ctx() ctx: RequestContext,
        @Args('profileIds') profileIds: ID[],
    ) {
        profileIds = await this.service.resolveEffectiveProfileIds(ctx, profileIds);
        const intersected = await this.service.getIntersectedPaymentMethods(ctx, profileIds);
        if (intersected.length === 0) return [];
        return this.service.findPaymentMethodsByIds(ctx, intersected.map(m => m.id));
    }

    @Query()
    async eligibleInstallmentOptions(
        @Ctx() ctx: RequestContext,
        @Args('profileIds') profileIds: ID[],
    ) {
        profileIds = await this.service.resolveEffectiveProfileIds(ctx, profileIds);
        return this.service.getIntersectedInstallmentOptions(ctx, profileIds);
    }

    @Query()
    async checkPaymentProfileCompatibility(
        @Ctx() ctx: RequestContext,
        @Args('profileIds') profileIds: ID[],
    ) {
        profileIds = await this.service.resolveEffectiveProfileIds(ctx, profileIds);
        const methods = await this.service.getIntersectedPaymentMethods(ctx, profileIds);
        return {
            compatible: methods.length > 0,
            intersectedCount: methods.length,
        };
    }

    @Query()
    async eligiblePaymentMethodsWithConfig(
        @Ctx() ctx: RequestContext,
        @Args('profileIds') profileIds: ID[],
    ) {
        profileIds = await this.service.resolveEffectiveProfileIds(ctx, profileIds);
        const intersected = await this.service.getIntersectedPaymentMethods(ctx, profileIds);
        if (intersected.length === 0) return [];
        const configs = new Map<ID, any>();
        for (const pid of profileIds) {
            const rows = await this.service.getMethodConfigsByProfile(ctx, pid);
            for (const r of rows) configs.set(r.paymentMethodId as any, r);
        }
        const full = await this.service.findPaymentMethodsByIds(ctx, intersected.map(m => m.id));
        return full.map((m: any) => {
            const cfg = configs.get(m.id);
            const options = cfg?.mode === 'installment' ? cfg.options ?? null : null;
            return { id: m.id, code: m.code, mode: cfg?.mode ?? 'installment', options, name: m.translations?.[0]?.name ?? m.code };
        });
    }

    @Query()
    async resolvePaymentMethodsForChannel(@Ctx() ctx: RequestContext) {
        // 规则见 docs/projects/vendure/12-payment-rules.md：
        // 租户启用中的本店支付档案并集；无任何本店档案时回落全局微信支付档案。
        return this.service.resolveEffectivePaymentMethods(ctx);
    }
}