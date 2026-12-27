import { Injectable } from '@nestjs/common';
import { In } from 'typeorm';
import {
    Channel,
    EntityNotFoundError,
    ID,
    ListQueryOptions,
    PaginatedList,
    PaymentMethodService,
    Permission,
    RequestContext,
    TransactionalConnection,
    UserInputError,
} from '@vendure/core';
import { PaymentProfile } from './payment-profile.entity';
import { PaymentProfileMethod } from './payment-profile-method.entity';
import { applyListSort } from '../common/list-sort';

/** 全局支付档案固定 code（超级管理员维护，租户导入来源） */
export const GLOBAL_PAYMENT_PROFILE_CODES = {
    wechat: 'wechatpay-global',
    balance: 'balance-pay-global',
    cod: 'cod-global',
} as const;

/** 微信支付全局方案的方法顺序：小程序 → 公众号 JSAPI → H5（与 C 端兜底链一致） */
export const WECHAT_PAYMENT_CODES = ['wechatpay-mp', 'wechatpay-jsapi', 'wechatpay-h5'];

@Injectable()
export class PaymentProfileService {
    constructor(
        private connection: TransactionalConnection,
        private paymentMethodService: PaymentMethodService,
    ) {}

    async findAll(
        ctx: RequestContext,
        options?: ListQueryOptions<PaymentProfile>,
    ): Promise<PaginatedList<PaymentProfile>> {
        const qb = this.connection
            .getRepository(ctx, PaymentProfile)
            .createQueryBuilder('pp')
            .leftJoinAndSelect('pp.paymentMethods', 'pm')
            .where('(pp.isGlobal = :isGlobal OR pp.ownerChannelId = :channelId)', {
                isGlobal: true,
                channelId: ctx.channelId,
            });
        if (options?.filter?.name?.contains) {
            qb.andWhere('pp.name LIKE :name', { name: `%${options.filter.name.contains}%` });
        }
        applyListSort(qb, 'pp', options?.sort, ['name', 'createdAt', 'updatedAt']);

        const skip = options?.skip || 0;
        const take = options?.take || 10;
        qb.skip(skip).take(take);
        const [items, totalItems] = await qb.getManyAndCount();
        await this.attachMethodConfigs(ctx, items);
        return { items, totalItems };
    }

    async findOne(ctx: RequestContext, id: ID): Promise<PaymentProfile | undefined> {
        const result = await this.connection
            .getRepository(ctx, PaymentProfile)
            .findOne({ where: { id: id as any }, relations: ['paymentMethods'] });
        if (result) {
            const methodConfigs = await this.connection
                .getRepository(ctx, PaymentProfileMethod)
                .find({ where: { profileId: String(result.id) } as any });
            (result as any).methodConfigs = methodConfigs;
        }
        return result ?? undefined;
    }

    async findByCode(ctx: RequestContext, code: string): Promise<PaymentProfile | undefined> {
        const result = await this.connection
            .getRepository(ctx, PaymentProfile)
            .findOne({ where: { code }, relations: ['paymentMethods'] });
        if (result) {
            const methodConfigs = await this.connection
                .getRepository(ctx, PaymentProfileMethod)
                .find({ where: { profileId: String(result.id) } as any });
            (result as any).methodConfigs = methodConfigs;
        }
        return result ?? undefined;
    }

    async create(ctx: RequestContext, input: any): Promise<PaymentProfile> {
        if (!input.paymentMethodIds?.length) {
            throw new UserInputError('支付档案至少需要选择一种支付方式');
        }
        assertPaymentProfileGlobalPermissions(ctx, 'create', undefined, input, { isGlobal: input.isGlobal === true });
        const repo = this.connection.getRepository(ctx, PaymentProfile);
        const profile = new PaymentProfile(input);
        profile.channels = [ctx.channel];
        profile.ownerChannelId = input.isGlobal ? null : ctx.channelId;
        profile.isGlobal = input.isGlobal ?? false;
        if (input.isGlobal === true) profile.isTenantDefault = false;
        if (input.paymentMethodIds?.length) {
            profile.paymentMethods = input.paymentMethodIds.map((id: ID) => ({ id } as any));
        }
        await repo.save(profile);
        if (input.methodConfigs?.length) {
            await this.replaceMethodConfigs(ctx, profile.id, input.methodConfigs);
        }
        // reload 以填充关联实体完整字段并挂 methodConfigs
        return (await this.findOne(ctx, profile.id)) as PaymentProfile;
    }

    async update(ctx: RequestContext, input: any): Promise<PaymentProfile> {
        const repo = this.connection.getRepository(ctx, PaymentProfile);
        const profile = await repo.findOne({
            where: { id: input.id },
            relations: ['paymentMethods'],
        });
        if (!profile) throw new EntityNotFoundError('PaymentProfile', input.id);
        assertPaymentProfileGlobalPermissions(ctx, 'update', profile, input, profile);
        if (profile.isGlobal && !ctx.userHasPermissions([Permission.SuperAdmin])) {
            throw new UserInputError('不能修改全局档案');
        }
        if (input.paymentMethodIds !== undefined) {
            if (input.paymentMethodIds.length === 0) {
                throw new UserInputError('支付档案至少需要选择一种支付方式');
            }
            profile.paymentMethods = input.paymentMethodIds.map((id: ID) => ({ id } as any));
        }
        const { id, paymentMethodIds, ...updateData } = input;
        // 超管切换 isGlobal 时维护归属与租户默认一致性
        if (input.isGlobal === true) {
            profile.ownerChannelId = null;
            profile.isTenantDefault = false;
        } else if (input.isGlobal === false) {
            profile.ownerChannelId = (ctx.channelId as any) ?? null;
        }
        Object.assign(profile, updateData);
        await repo.save(profile);
        if (input.methodConfigs !== undefined) {
            await this.replaceMethodConfigs(ctx, profile.id, input.methodConfigs);
        }
        return (await this.findOne(ctx, profile.id)) as PaymentProfile;
    }

    async delete(ctx: RequestContext, id: ID): Promise<void> {
        const repo = this.connection.getRepository(ctx, PaymentProfile);
        const result = await repo.manager.query(
            `SELECT COUNT(*) as count FROM product_variant WHERE "customFieldsPaymentprofileid" = $1`,
            [String(id)]
        );
        const count = parseInt(result?.[0]?.count || '0', 10);
        if (count > 0) {
            throw new UserInputError(`有 ${count} 个商品引用此档案，请先重新分配`);
        }
        const profile = await repo.findOne({ where: { id: id as any } });
        if (!profile) throw new EntityNotFoundError('PaymentProfile', id);
        assertPaymentProfileGlobalPermissions(ctx, 'delete', profile, undefined, profile);
        const jmRepo = this.connection.getRepository(ctx, PaymentProfileMethod);
        await jmRepo.delete({ profileId: String(id) } as any);
        await repo.remove(profile);
    }

    async assignToVariants(
        ctx: RequestContext,
        variantIds: ID[],
        profileId: ID,
    ): Promise<void> {
        const profile = await this.findOne(ctx, profileId);
        if (!profile) throw new EntityNotFoundError('PaymentProfile', profileId);
        const repo = this.connection.getRepository(ctx, 'ProductVariant');
        const ids = variantIds.map(id => Number(id));
        const placeholders = ids.map((_, i) => `$${i + 2}`).join(',');
        await repo.manager.query(
            `UPDATE product_variant SET "customFieldsPaymentprofileid" = $1 WHERE id IN (${placeholders})`,
            [String(profileId), ...ids]
        );
    }

    async getIntersectedPaymentMethods(
        ctx: RequestContext,
        profileIds: ID[],
    ): Promise<Array<{ id: ID; code: string }>> {
        if (profileIds.length === 0) return [];
        if (profileIds.length === 1) {
            const profile = await this.findOne(ctx, profileIds[0]);
            return (profile?.paymentMethods ?? []).map(pm => ({ id: pm.id, code: pm.code }));
        }
        const qb = this.connection
            .getRepository(ctx, PaymentProfile)
            .createQueryBuilder('pp')
            .innerJoin('pp.paymentMethods', 'pm')
            .select('pm.id', 'id')
            .addSelect('pm.code', 'code')
            .where('pp.id IN (:...profileIds)', { profileIds })
            .groupBy('pm.id')
            .addGroupBy('pm.code')
            .having('COUNT(DISTINCT pp.id) = :count', { count: profileIds.length });
        return qb.getRawMany();
    }

    /**
     * 按交集 id 查询完整 PaymentMethod 实体（供 Shop API 返回完整字段）
     * PaymentMethod 是 translatable 实体，需 join translations 加载 name
     */
    async findPaymentMethodsByIds(ctx: RequestContext, ids: ID[]): Promise<any[]> {
        if (ids.length === 0) return [];
        return this.connection
            .getRepository(ctx, 'PaymentMethod')
            .createQueryBuilder('pm')
            .leftJoinAndSelect('pm.translations', 't')
            .where('pm.id IN (:...ids)', { ids })
            .getMany();
    }

    async getIntersectedInstallmentOptions(
        ctx: RequestContext,
        profileIds: ID[],
    ): Promise<Record<string, any> | null> {
        if (profileIds.length === 0) return null;
        const profiles = await this.connection
            .getRepository(ctx, PaymentProfile)
            .find({ where: { id: profileIds as any } as any });
        const profilesWithInstallment = profiles.filter(p => p.installmentOptions);
        if (profilesWithInstallment.length === 0) return null;

        const result: Record<string, any> = {};
        for (const provider of ['alipay', 'wechatpay']) {
            const allPeriods = profilesWithInstallment
                .filter(p => p.installmentOptions?.[provider]?.huabei?.periods)
                .map(p => (p.installmentOptions as any)[provider].huabei.periods);
            if (allPeriods.length < profilesWithInstallment.length) continue;
            const intersected = allPeriods.reduce((a: any[], b: any[]) => a.filter(v => b.includes(v)));
            if (intersected.length > 0) {
                result[provider] = { huabei: { periods: intersected } };
            }
        }
        return Object.keys(result).length > 0 ? result : null;
    }

    private async replaceMethodConfigs(
        ctx: RequestContext,
        profileId: any,
        configs: Array<{ paymentMethodId: any; mode?: string; options?: any }>,
    ): Promise<void> {
        const jmRepo = this.connection.getRepository(ctx, PaymentProfileMethod);
        await jmRepo.delete({ profileId: String(profileId) } as any);
        for (const cfg of configs) {
            await jmRepo.save(new PaymentProfileMethod({
                profileId: String(profileId),
                paymentMethodId: String(cfg.paymentMethodId),
                mode: cfg.mode ?? 'installment',
                options: cfg.options ?? null,
            } as any));
        }
    }

    async setTenantDefault(ctx: RequestContext, id: any): Promise<void> {
        const repo = this.connection.getRepository(ctx, PaymentProfile);
        const profile = await repo.findOne({ where: { id: id as any } });
        if (!profile) throw new UserInputError('档案不存在');
        if (profile.isGlobal) throw new UserInputError('全局档案不能设为租户默认');
        await this.connection
            .getRepository(ctx, PaymentProfile)
            .createQueryBuilder()
            .update()
            .set({ isTenantDefault: false })
            .where('"ownerChannelId" = :channelId AND "isGlobal" = false', { channelId: ctx.channelId })
            .execute();
        profile.isTenantDefault = true;
        await repo.save(profile);
    }

    async getTenantDefault(ctx: RequestContext): Promise<PaymentProfile | undefined> {
        const profile = await this.connection
            .getRepository(ctx, PaymentProfile)
            .findOne({
                where: { isGlobal: false, ownerChannelId: ctx.channelId as any, isTenantDefault: true, enabled: true },
                relations: ['paymentMethods'],
            });
        return profile ?? undefined;
    }

    /**
     * 全局微信支付兜底档案：租户未配置自己的默认支付档案时使用。
     * 约定 code = `wechatpay-global`（后台“微信支付”全局档案）。
     */
    async findGlobalFallback(ctx: RequestContext): Promise<PaymentProfile | undefined> {
        const profile = await this.connection
            .getRepository(ctx, PaymentProfile)
            .findOne({
                where: { isGlobal: true, code: GLOBAL_PAYMENT_PROFILE_CODES.wechat, enabled: true },
                relations: ['paymentMethods'],
            });
        return profile ?? undefined;
    }

    /** 本租户自建支付档案（含停用，按需过滤） */
    async findTenantProfiles(ctx: RequestContext): Promise<PaymentProfile[]> {
        const items = await this.connection
            .getRepository(ctx, PaymentProfile)
            .createQueryBuilder('pp')
            .leftJoinAndSelect('pp.paymentMethods', 'pm')
            .where('pp.isGlobal = :isGlobal AND pp.ownerChannelId = :channelId', {
                isGlobal: false,
                channelId: ctx.channelId,
            })
            .getMany();
        await this.attachMethodConfigs(ctx, items);
        return items;
    }

    /** 当前渠道已挂载且启用的支付方式（含翻译 name） */
    async getChannelPaymentMethods(ctx: RequestContext, channelId: ID = ctx.channelId): Promise<any[]> {
        const cid = Number.isFinite(Number(channelId)) ? Number(channelId) : channelId;
        return this.connection
            .getRepository(ctx, 'PaymentMethod')
            .createQueryBuilder('pm')
            .leftJoinAndSelect('pm.translations', 't')
            .innerJoin('pm.channels', 'ch')
            .where('ch.id = :channelId', { channelId: cid })
            .andWhere('pm.enabled = :enabled', { enabled: true })
            .getMany();
    }

    /**
     * 租户从全局支付档案导入一份本店档案（可编辑、可停用/启用、可设默认）。
     * 方法按 code 映射到当前渠道已挂载的支付方式；重复导入幂等返回已导入档案。
     */
    async importGlobalProfile(ctx: RequestContext, globalProfileId: ID): Promise<PaymentProfile> {
        const repo = this.connection.getRepository(ctx, PaymentProfile);
        const global = await repo.findOne({
            where: { id: globalProfileId as any },
            relations: ['paymentMethods'],
        });
        if (!global) throw new EntityNotFoundError('PaymentProfile', globalProfileId);
        if (!global.isGlobal) throw new UserInputError('只能从全局支付档案导入');
        const code = `${global.code}-c${ctx.channelId}`;
        const existing = await repo.findOne({
            where: { isGlobal: false, ownerChannelId: ctx.channelId as any, code } as any,
            relations: ['paymentMethods'],
        });
        if (existing) return (await this.findOne(ctx, existing.id)) as PaymentProfile;

        const channelMethods = await this.getChannelPaymentMethods(ctx, ctx.channelId);
        const byCode = new Map<string, any>(channelMethods.map(m => [m.code, m]));
        const globalCfgs = await this.getMethodConfigsByProfile(ctx, global.id);
        const cfgByMethodId = new Map(globalCfgs.map(c => [String(c.paymentMethodId), c]));
        const mapped: Array<{ method: any; cfg?: PaymentProfileMethod }> = [];
        const seen = new Set<string>();
        for (const pm of global.paymentMethods ?? []) {
            const m = byCode.get((pm as any).code);
            if (!m || seen.has(m.code)) continue;
            seen.add(m.code);
            mapped.push({ method: m, cfg: cfgByMethodId.get(String(pm.id)) });
        }
        if (!mapped.length) {
            throw new UserInputError('该全局档案中的支付方式当前渠道均未开通，请先开通支付方式');
        }
        const profile = new PaymentProfile({
            name: global.name,
            description: global.description ?? '',
            code,
            isGlobal: false,
            enabled: true,
            isTenantDefault: false,
            installmentOptions: global.installmentOptions,
            ownerChannelId: ctx.channelId,
        } as any);
        profile.channels = [ctx.channel];
        profile.paymentMethods = mapped.map(x => ({ id: x.method.id } as any));
        await repo.save(profile);
        const configs = mapped
            .filter(x => x.cfg)
            .map(x => ({ paymentMethodId: x.method.id, mode: x.cfg!.mode, options: x.cfg!.options }));
        if (configs.length) await this.replaceMethodConfigs(ctx, profile.id, configs);
        return (await this.findOne(ctx, profile.id)) as PaymentProfile;
    }

    /**
     * 渠道实际生效的支付方式（C 端展示口径）：
     * - 租户存在支付档案（含停用）→ 只取「启用」的租户档案并集（全部停用即返回空，尊重租户决定）；
     * - 租户没有任何支付档案（存量未迁移）→ 回退全局微信支付档案；仍为空则回退渠道全部启用方式。
     * 档案里的方式按 code 映射到当前渠道已挂载的支付方式，避免跨渠道 method id 不一致。
     */
    async resolveEffectivePaymentMethods(ctx: RequestContext) {
        const tenantProfiles = await this.findTenantProfiles(ctx);
        const channelMethods = await this.getChannelPaymentMethods(ctx, ctx.channelId);
        const byCode = new Map<string, any>(channelMethods.map(m => [m.code, m]));

        const build = (profiles: PaymentProfile[]) => {
            const seen = new Set<string>();
            const out: any[] = [];
            for (const p of profiles) {
                const cfgs = ((p as any).methodConfigs ?? []) as PaymentProfileMethod[];
                for (const pm of (p.paymentMethods ?? [])) {
                    const m = byCode.get((pm as any).code);
                    if (!m || seen.has(m.code)) continue;
                    seen.add(m.code);
                    const cfg = cfgs.find(c => String(c.paymentMethodId) === String(pm.id));
                    out.push({
                        id: m.id,
                        code: m.code,
                        mode: cfg?.mode ?? 'installment',
                        options: cfg?.mode === 'installment' ? cfg.options ?? null : null,
                        name: m.translations?.[0]?.name ?? m.code,
                    });
                }
            }
            return out;
        };

        if (tenantProfiles.length > 0) {
            return build(tenantProfiles.filter(p => p.enabled !== false));
        }
        const global = await this.findGlobalFallback(ctx);
        if (global) {
            (global as any).methodConfigs = await this.getMethodConfigsByProfile(ctx, global.id);
            const resolved = build([global]);
            if (resolved.length > 0) return resolved;
        }
        return channelMethods.map(m => ({
            id: m.id,
            code: m.code,
            mode: 'installment',
            options: null,
            name: m.translations?.[0]?.name ?? m.code,
        }));
    }

    /**
     * 幂等确保三张全局支付档案存在：微信支付 / 余额支付 / 货到付款。
     * 超级管理员维护，租户通过「从全局导入」生成本店档案并决定是否启用。
     */
    async ensureGlobalPaymentProfiles(ctx: RequestContext): Promise<void> {
        const repo = this.connection.getRepository(ctx, PaymentProfile);
        const allMethods: any[] = await this.connection
            .getRepository(ctx, 'PaymentMethod')
            .createQueryBuilder('pm')
            .leftJoinAndSelect('pm.translations', 't')
            .where('pm.enabled = :enabled', { enabled: true })
            .getMany();
        let counts: Array<{ id: any; code: string; cnt: any }> = [];
        try {
            counts = await repo.manager.query(
                `select pm.id as id, pm.code as code, count(j."channelId") as cnt
                 from payment_method pm
                 left join payment_method_channels_channel j on j."paymentMethodId" = pm.id
                 where pm.enabled = true
                 group by pm.id, pm.code`,
            );
        } catch {
            counts = [];
        }
        const countById = new Map<string, number>();
        for (const r of counts) countById.set(String(r.id), Number(r.cnt || 0));
        const pickMethod = (code: string): any | undefined => {
            const list = allMethods.filter(m => m.code === code);
            if (!list.length) return undefined;
            return list.sort(
                (a, b) => (countById.get(String(b.id)) ?? 0) - (countById.get(String(a.id)) ?? 0),
            )[0];
        };

        const ensureProfile = async (
            code: string,
            name: string,
            description: string,
            methodCodes: string[],
        ) => {
            const methods = methodCodes.map(pickMethod).filter(Boolean) as any[];
            if (!methods.length) return;
            let profile = await repo.findOne({ where: { code }, relations: ['paymentMethods'] });
            if (!profile) {
                profile = new PaymentProfile({
                    name,
                    description,
                    code,
                    isGlobal: true,
                    enabled: true,
                    isTenantDefault: false,
                    ownerChannelId: null,
                } as any);
                profile.channels = [ctx.channel];
                await repo.save(profile);
                await repo
                    .createQueryBuilder()
                    .relation(PaymentProfile, 'paymentMethods')
                    .of(profile.id)
                    .add(methods.map(m => String(m.id)));
                return;
            }
            const existing = profile.paymentMethods ?? [];
            const existingCodes = new Set(existing.map(m => m.code));
            const missing = methods.some(m => !existingCodes.has(m.code));
            if (
                profile.isGlobal !== true ||
                profile.enabled !== true ||
                profile.name !== name ||
                profile.description !== description
            ) {
                // 不用 save(profile) 直接回写 ManyToMany（已存在 join 行会触发重复主键），
                // 基础字段用 update，缺失的方法用 relation add 补齐。
                await repo.update(profile.id, {
                    isGlobal: true,
                    ownerChannelId: null,
                    name,
                    description,
                    enabled: true,
                } as any);
            }
            if (missing) {
                const addIds = methods
                    .filter(m => !existingCodes.has(m.code))
                    .map(m => String(m.id));
                if (addIds.length) {
                    await repo
                        .createQueryBuilder()
                        .relation(PaymentProfile, 'paymentMethods')
                        .of(profile.id)
                        .add(addIds);
                }
            }
        };

        await ensureProfile(
            GLOBAL_PAYMENT_PROFILE_CODES.wechat,
            '微信支付',
            '微信支付（小程序 / 公众号 JSAPI / H5）',
            WECHAT_PAYMENT_CODES,
        );
        await ensureProfile(
            GLOBAL_PAYMENT_PROFILE_CODES.balance,
            '余额支付',
            '使用账户余额支付',
            ['balance-pay'],
        );
        await ensureProfile(
            GLOBAL_PAYMENT_PROFILE_CODES.cod,
            '货到付款',
            '货到付款（含门店收银）',
            ['cash-on-delivery', 'cod-payment-template'],
        );
    }

    /**
     * 为指定租户幂等开通默认微信支付方案（本店档案，enabled=true）。
     * 已存在（即使被租户停用）不覆盖，尊重租户开关。
     */
    async ensureTenantWechatProfile(ctx: RequestContext, channelId: ID): Promise<void> {
        const repo = this.connection.getRepository(ctx, PaymentProfile);
        const code = `${GLOBAL_PAYMENT_PROFILE_CODES.wechat}-c${channelId}`;
        const existing = await repo.findOne({
            where: { isGlobal: false, ownerChannelId: channelId as any, code } as any,
            relations: ['paymentMethods'],
        });
        if (existing) return;

        const channelMethods = await this.getChannelPaymentMethods(ctx, channelId);
        const byCode = new Map<string, any>(channelMethods.map(m => [m.code, m]));
        const allMethods: any[] = await this.connection
            .getRepository(ctx, 'PaymentMethod')
            .createQueryBuilder('pm')
            .leftJoinAndSelect('pm.translations', 't')
            .where('pm.enabled = :enabled', { enabled: true })
            .getMany();
        const toAttach: ID[] = [];
        const selected: any[] = [];
        for (const methodCode of WECHAT_PAYMENT_CODES) {
            const existingMethod = byCode.get(methodCode);
            if (existingMethod) {
                selected.push(existingMethod);
                continue;
            }
            const candidate = allMethods.find(m => m.code === methodCode);
            if (candidate) {
                toAttach.push(candidate.id);
                selected.push(candidate);
            }
        }
        if (!selected.length) return;
        if (toAttach.length) {
            try {
                await this.paymentMethodService.assignPaymentMethodsToChannel(ctx, {
                    channelId,
                    paymentMethodIds: toAttach,
                });
            } catch {
                // 挂载失败不阻塞：已有可用方式仍可创建档案
            }
        }
        const channel = await this.connection
            .getRepository(ctx, Channel)
            .findOne({ where: { id: channelId as any } });
        const hasDefault = await repo.findOne({
            where: { isGlobal: false, ownerChannelId: channelId as any, isTenantDefault: true } as any,
        });
        const profile = new PaymentProfile({
            name: '微信支付',
            description: '微信支付（小程序 / 公众号 JSAPI / H5）',
            code,
            isGlobal: false,
            enabled: true,
            isTenantDefault: !hasDefault,
            ownerChannelId: channelId,
        } as any);
        profile.channels = channel ? [channel] : [];
        profile.paymentMethods = selected.map(m => ({ id: m.id } as any));
        await repo.save(profile);
    }

    /** 为全部渠道补齐默认微信支付方案（幂等） */
    async ensureTenantWechatProfilesForAllChannels(ctx: RequestContext): Promise<void> {
        const channels = await this.connection.getRepository(ctx, Channel).find({});
        for (const channel of channels) {
            await this.ensureTenantWechatProfile(ctx, channel.id as any);
        }
    }

    /**
     * 解析变体绑定的档案集合（含默认回退）：
     * - 变体绑定的档案若已停用（enabled=false），视为未绑定，回退到租户默认档案；
     * - 回退命中（含租户默认）同样排除停用档案（见 getTenantDefault）；
     * - 返回去重后的有效档案 id 列表，供交集/匹配使用，保证停用档案不参与变体绑定匹配。
     */
    async resolveEffectiveProfileIds(ctx: RequestContext, profileIds: ID[]): Promise<ID[]> {
        const seen = new Set<string>();
        const result: ID[] = [];
        for (const pid of profileIds) {
            const profile = await this.findOne(ctx, pid as any);
            let effective: ID | undefined = profile?.enabled === false
                ? (await this.getTenantDefault(ctx))?.id as ID | undefined
                : pid;
            if (effective == null) continue;
            const key = String(effective);
            if (seen.has(key)) continue;
            seen.add(key);
            result.push(effective);
        }
        return result;
    }

    async getMethodConfigsByProfile(ctx: RequestContext, profileId: any): Promise<any[]> {
        return this.connection
            .getRepository(ctx, PaymentProfileMethod)
            .find({ where: { profileId: String(profileId) } as any });
    }

    /**
     * 为列表查询批量填充 methodConfigs，避免 schema 非空字段返回 null 导致查询整体失败。
     */
    private async attachMethodConfigs(ctx: RequestContext, items: PaymentProfile[]): Promise<void> {
        if (!items.length) return;
        const ids = items.map(i => String(i.id));
        const rows = await this.connection
            .getRepository(ctx, PaymentProfileMethod)
            .find({ where: { profileId: In(ids) } as any });
        const byProfile = new Map<string, PaymentProfileMethod[]>();
        for (const r of rows) {
            const k = r.profileId;
            if (!byProfile.has(k)) byProfile.set(k, []);
            byProfile.get(k)!.push(r);
        }
        for (const item of items) {
            (item as any).methodConfigs = byProfile.get(String(item.id)) ?? [];
        }
    }
}

/**
 * 支付档案「全局属性」权限校验（与配送档案同口径，纯函数便于单测）。
 * - 仅超级管理员可创建全局档案 / 修改 isGlobal / 删除全局档案；
 * - 租户可创建/修改/删除本店档案，但不能把本店档案改成全局。
 */
export function assertPaymentProfileGlobalPermissions(
    ctx: RequestContext,
    action: 'create' | 'update' | 'delete',
    profile: { isGlobal: boolean } | undefined,
    input: Partial<any> | undefined,
    target: { isGlobal: boolean } | undefined,
): void {
    const isSuper = ctx.userHasPermissions([Permission.SuperAdmin]);
    if (action === 'create') {
        if (input?.isGlobal === true && !isSuper) {
            throw new UserInputError('仅超级管理员可创建全局档案');
        }
        return;
    }
    if (action === 'update') {
        if (input?.isGlobal !== undefined && input?.isGlobal !== target?.isGlobal && !isSuper) {
            throw new UserInputError('仅超级管理员可修改全局属性');
        }
        return;
    }
    if (action === 'delete') {
        if (target?.isGlobal === true && !isSuper) {
            throw new UserInputError('仅超级管理员可删除全局档案');
        }
    }
}