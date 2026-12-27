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
var __rest = (this && this.__rest) || function (s, e) {
    var t = {};
    for (var p in s) if (Object.prototype.hasOwnProperty.call(s, p) && e.indexOf(p) < 0)
        t[p] = s[p];
    if (s != null && typeof Object.getOwnPropertySymbols === "function")
        for (var i = 0, p = Object.getOwnPropertySymbols(s); i < p.length; i++) {
            if (e.indexOf(p[i]) < 0 && Object.prototype.propertyIsEnumerable.call(s, p[i]))
                t[p[i]] = s[p[i]];
        }
    return t;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.PaymentProfileService = exports.WECHAT_PAYMENT_CODES = exports.GLOBAL_PAYMENT_PROFILE_CODES = void 0;
exports.assertPaymentProfileGlobalPermissions = assertPaymentProfileGlobalPermissions;
const common_1 = require("@nestjs/common");
const typeorm_1 = require("typeorm");
const core_1 = require("@vendure/core");
const payment_profile_entity_1 = require("./payment-profile.entity");
const payment_profile_method_entity_1 = require("./payment-profile-method.entity");
const list_sort_1 = require("../common/list-sort");
/** 全局支付档案固定 code（超级管理员维护，租户导入来源） */
exports.GLOBAL_PAYMENT_PROFILE_CODES = {
    wechat: 'wechatpay-global',
    balance: 'balance-pay-global',
    cod: 'cod-global',
};
/** 微信支付全局方案的方法顺序：小程序 → 公众号 JSAPI → H5（与 C 端兜底链一致） */
exports.WECHAT_PAYMENT_CODES = ['wechatpay-mp', 'wechatpay-jsapi', 'wechatpay-h5'];
let PaymentProfileService = class PaymentProfileService {
    constructor(connection, paymentMethodService) {
        this.connection = connection;
        this.paymentMethodService = paymentMethodService;
    }
    async findAll(ctx, options) {
        var _a, _b;
        const qb = this.connection
            .getRepository(ctx, payment_profile_entity_1.PaymentProfile)
            .createQueryBuilder('pp')
            .leftJoinAndSelect('pp.paymentMethods', 'pm')
            .where('(pp.isGlobal = :isGlobal OR pp.ownerChannelId = :channelId)', {
            isGlobal: true,
            channelId: ctx.channelId,
        });
        if ((_b = (_a = options === null || options === void 0 ? void 0 : options.filter) === null || _a === void 0 ? void 0 : _a.name) === null || _b === void 0 ? void 0 : _b.contains) {
            qb.andWhere('pp.name LIKE :name', { name: `%${options.filter.name.contains}%` });
        }
        (0, list_sort_1.applyListSort)(qb, 'pp', options === null || options === void 0 ? void 0 : options.sort, ['name', 'createdAt', 'updatedAt']);
        const skip = (options === null || options === void 0 ? void 0 : options.skip) || 0;
        const take = (options === null || options === void 0 ? void 0 : options.take) || 10;
        qb.skip(skip).take(take);
        const [items, totalItems] = await qb.getManyAndCount();
        await this.attachMethodConfigs(ctx, items);
        return { items, totalItems };
    }
    async findOne(ctx, id) {
        const result = await this.connection
            .getRepository(ctx, payment_profile_entity_1.PaymentProfile)
            .findOne({ where: { id: id }, relations: ['paymentMethods'] });
        if (result) {
            const methodConfigs = await this.connection
                .getRepository(ctx, payment_profile_method_entity_1.PaymentProfileMethod)
                .find({ where: { profileId: String(result.id) } });
            result.methodConfigs = methodConfigs;
        }
        return result !== null && result !== void 0 ? result : undefined;
    }
    async findByCode(ctx, code) {
        const result = await this.connection
            .getRepository(ctx, payment_profile_entity_1.PaymentProfile)
            .findOne({ where: { code }, relations: ['paymentMethods'] });
        if (result) {
            const methodConfigs = await this.connection
                .getRepository(ctx, payment_profile_method_entity_1.PaymentProfileMethod)
                .find({ where: { profileId: String(result.id) } });
            result.methodConfigs = methodConfigs;
        }
        return result !== null && result !== void 0 ? result : undefined;
    }
    async create(ctx, input) {
        var _a, _b, _c, _d;
        if (!((_a = input.paymentMethodIds) === null || _a === void 0 ? void 0 : _a.length)) {
            throw new core_1.UserInputError('支付档案至少需要选择一种支付方式');
        }
        assertPaymentProfileGlobalPermissions(ctx, 'create', undefined, input, { isGlobal: input.isGlobal === true });
        const repo = this.connection.getRepository(ctx, payment_profile_entity_1.PaymentProfile);
        const profile = new payment_profile_entity_1.PaymentProfile(input);
        profile.channels = [ctx.channel];
        profile.ownerChannelId = input.isGlobal ? null : ctx.channelId;
        profile.isGlobal = (_b = input.isGlobal) !== null && _b !== void 0 ? _b : false;
        if (input.isGlobal === true)
            profile.isTenantDefault = false;
        if ((_c = input.paymentMethodIds) === null || _c === void 0 ? void 0 : _c.length) {
            profile.paymentMethods = input.paymentMethodIds.map((id) => ({ id }));
        }
        await repo.save(profile);
        if ((_d = input.methodConfigs) === null || _d === void 0 ? void 0 : _d.length) {
            await this.replaceMethodConfigs(ctx, profile.id, input.methodConfigs);
        }
        // reload 以填充关联实体完整字段并挂 methodConfigs
        return (await this.findOne(ctx, profile.id));
    }
    async update(ctx, input) {
        var _a;
        const repo = this.connection.getRepository(ctx, payment_profile_entity_1.PaymentProfile);
        const profile = await repo.findOne({
            where: { id: input.id },
            relations: ['paymentMethods'],
        });
        if (!profile)
            throw new core_1.EntityNotFoundError('PaymentProfile', input.id);
        assertPaymentProfileGlobalPermissions(ctx, 'update', profile, input, profile);
        if (profile.isGlobal && !ctx.userHasPermissions([core_1.Permission.SuperAdmin])) {
            throw new core_1.UserInputError('不能修改全局档案');
        }
        if (input.paymentMethodIds !== undefined) {
            if (input.paymentMethodIds.length === 0) {
                throw new core_1.UserInputError('支付档案至少需要选择一种支付方式');
            }
            profile.paymentMethods = input.paymentMethodIds.map((id) => ({ id }));
        }
        const { id, paymentMethodIds } = input, updateData = __rest(input, ["id", "paymentMethodIds"]);
        // 超管切换 isGlobal 时维护归属与租户默认一致性
        if (input.isGlobal === true) {
            profile.ownerChannelId = null;
            profile.isTenantDefault = false;
        }
        else if (input.isGlobal === false) {
            profile.ownerChannelId = (_a = ctx.channelId) !== null && _a !== void 0 ? _a : null;
        }
        Object.assign(profile, updateData);
        await repo.save(profile);
        if (input.methodConfigs !== undefined) {
            await this.replaceMethodConfigs(ctx, profile.id, input.methodConfigs);
        }
        return (await this.findOne(ctx, profile.id));
    }
    async delete(ctx, id) {
        var _a;
        const repo = this.connection.getRepository(ctx, payment_profile_entity_1.PaymentProfile);
        const result = await repo.manager.query(`SELECT COUNT(*) as count FROM product_variant WHERE "customFieldsPaymentprofileid" = $1`, [String(id)]);
        const count = parseInt(((_a = result === null || result === void 0 ? void 0 : result[0]) === null || _a === void 0 ? void 0 : _a.count) || '0', 10);
        if (count > 0) {
            throw new core_1.UserInputError(`有 ${count} 个商品引用此档案，请先重新分配`);
        }
        const profile = await repo.findOne({ where: { id: id } });
        if (!profile)
            throw new core_1.EntityNotFoundError('PaymentProfile', id);
        assertPaymentProfileGlobalPermissions(ctx, 'delete', profile, undefined, profile);
        const jmRepo = this.connection.getRepository(ctx, payment_profile_method_entity_1.PaymentProfileMethod);
        await jmRepo.delete({ profileId: String(id) });
        await repo.remove(profile);
    }
    async assignToVariants(ctx, variantIds, profileId) {
        const profile = await this.findOne(ctx, profileId);
        if (!profile)
            throw new core_1.EntityNotFoundError('PaymentProfile', profileId);
        const repo = this.connection.getRepository(ctx, 'ProductVariant');
        const ids = variantIds.map(id => Number(id));
        const placeholders = ids.map((_, i) => `$${i + 2}`).join(',');
        await repo.manager.query(`UPDATE product_variant SET "customFieldsPaymentprofileid" = $1 WHERE id IN (${placeholders})`, [String(profileId), ...ids]);
    }
    async getIntersectedPaymentMethods(ctx, profileIds) {
        var _a;
        if (profileIds.length === 0)
            return [];
        if (profileIds.length === 1) {
            const profile = await this.findOne(ctx, profileIds[0]);
            return ((_a = profile === null || profile === void 0 ? void 0 : profile.paymentMethods) !== null && _a !== void 0 ? _a : []).map(pm => ({ id: pm.id, code: pm.code }));
        }
        const qb = this.connection
            .getRepository(ctx, payment_profile_entity_1.PaymentProfile)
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
    async findPaymentMethodsByIds(ctx, ids) {
        if (ids.length === 0)
            return [];
        return this.connection
            .getRepository(ctx, 'PaymentMethod')
            .createQueryBuilder('pm')
            .leftJoinAndSelect('pm.translations', 't')
            .where('pm.id IN (:...ids)', { ids })
            .getMany();
    }
    async getIntersectedInstallmentOptions(ctx, profileIds) {
        if (profileIds.length === 0)
            return null;
        const profiles = await this.connection
            .getRepository(ctx, payment_profile_entity_1.PaymentProfile)
            .find({ where: { id: profileIds } });
        const profilesWithInstallment = profiles.filter(p => p.installmentOptions);
        if (profilesWithInstallment.length === 0)
            return null;
        const result = {};
        for (const provider of ['alipay', 'wechatpay']) {
            const allPeriods = profilesWithInstallment
                .filter(p => { var _a, _b, _c; return (_c = (_b = (_a = p.installmentOptions) === null || _a === void 0 ? void 0 : _a[provider]) === null || _b === void 0 ? void 0 : _b.huabei) === null || _c === void 0 ? void 0 : _c.periods; })
                .map(p => p.installmentOptions[provider].huabei.periods);
            if (allPeriods.length < profilesWithInstallment.length)
                continue;
            const intersected = allPeriods.reduce((a, b) => a.filter(v => b.includes(v)));
            if (intersected.length > 0) {
                result[provider] = { huabei: { periods: intersected } };
            }
        }
        return Object.keys(result).length > 0 ? result : null;
    }
    async replaceMethodConfigs(ctx, profileId, configs) {
        var _a, _b;
        const jmRepo = this.connection.getRepository(ctx, payment_profile_method_entity_1.PaymentProfileMethod);
        await jmRepo.delete({ profileId: String(profileId) });
        for (const cfg of configs) {
            await jmRepo.save(new payment_profile_method_entity_1.PaymentProfileMethod({
                profileId: String(profileId),
                paymentMethodId: String(cfg.paymentMethodId),
                mode: (_a = cfg.mode) !== null && _a !== void 0 ? _a : 'installment',
                options: (_b = cfg.options) !== null && _b !== void 0 ? _b : null,
            }));
        }
    }
    async setTenantDefault(ctx, id) {
        const repo = this.connection.getRepository(ctx, payment_profile_entity_1.PaymentProfile);
        const profile = await repo.findOne({ where: { id: id } });
        if (!profile)
            throw new core_1.UserInputError('档案不存在');
        if (profile.isGlobal)
            throw new core_1.UserInputError('全局档案不能设为租户默认');
        await this.connection
            .getRepository(ctx, payment_profile_entity_1.PaymentProfile)
            .createQueryBuilder()
            .update()
            .set({ isTenantDefault: false })
            .where('"ownerChannelId" = :channelId AND "isGlobal" = false', { channelId: ctx.channelId })
            .execute();
        profile.isTenantDefault = true;
        await repo.save(profile);
    }
    async getTenantDefault(ctx) {
        const profile = await this.connection
            .getRepository(ctx, payment_profile_entity_1.PaymentProfile)
            .findOne({
            where: { isGlobal: false, ownerChannelId: ctx.channelId, isTenantDefault: true, enabled: true },
            relations: ['paymentMethods'],
        });
        return profile !== null && profile !== void 0 ? profile : undefined;
    }
    /**
     * 全局微信支付兜底档案：租户未配置自己的默认支付档案时使用。
     * 约定 code = `wechatpay-global`（后台“微信支付”全局档案）。
     */
    async findGlobalFallback(ctx) {
        const profile = await this.connection
            .getRepository(ctx, payment_profile_entity_1.PaymentProfile)
            .findOne({
            where: { isGlobal: true, code: exports.GLOBAL_PAYMENT_PROFILE_CODES.wechat, enabled: true },
            relations: ['paymentMethods'],
        });
        return profile !== null && profile !== void 0 ? profile : undefined;
    }
    /** 本租户自建支付档案（含停用，按需过滤） */
    async findTenantProfiles(ctx) {
        const items = await this.connection
            .getRepository(ctx, payment_profile_entity_1.PaymentProfile)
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
    async getChannelPaymentMethods(ctx, channelId = ctx.channelId) {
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
    async importGlobalProfile(ctx, globalProfileId) {
        var _a, _b;
        const repo = this.connection.getRepository(ctx, payment_profile_entity_1.PaymentProfile);
        const global = await repo.findOne({
            where: { id: globalProfileId },
            relations: ['paymentMethods'],
        });
        if (!global)
            throw new core_1.EntityNotFoundError('PaymentProfile', globalProfileId);
        if (!global.isGlobal)
            throw new core_1.UserInputError('只能从全局支付档案导入');
        const code = `${global.code}-c${ctx.channelId}`;
        const existing = await repo.findOne({
            where: { isGlobal: false, ownerChannelId: ctx.channelId, code },
            relations: ['paymentMethods'],
        });
        if (existing)
            return (await this.findOne(ctx, existing.id));
        const channelMethods = await this.getChannelPaymentMethods(ctx, ctx.channelId);
        const byCode = new Map(channelMethods.map(m => [m.code, m]));
        const globalCfgs = await this.getMethodConfigsByProfile(ctx, global.id);
        const cfgByMethodId = new Map(globalCfgs.map(c => [String(c.paymentMethodId), c]));
        const mapped = [];
        const seen = new Set();
        for (const pm of (_a = global.paymentMethods) !== null && _a !== void 0 ? _a : []) {
            const m = byCode.get(pm.code);
            if (!m || seen.has(m.code))
                continue;
            seen.add(m.code);
            mapped.push({ method: m, cfg: cfgByMethodId.get(String(pm.id)) });
        }
        if (!mapped.length) {
            throw new core_1.UserInputError('该全局档案中的支付方式当前渠道均未开通，请先开通支付方式');
        }
        const profile = new payment_profile_entity_1.PaymentProfile({
            name: global.name,
            description: (_b = global.description) !== null && _b !== void 0 ? _b : '',
            code,
            isGlobal: false,
            enabled: true,
            isTenantDefault: false,
            installmentOptions: global.installmentOptions,
            ownerChannelId: ctx.channelId,
        });
        profile.channels = [ctx.channel];
        profile.paymentMethods = mapped.map(x => ({ id: x.method.id }));
        await repo.save(profile);
        const configs = mapped
            .filter(x => x.cfg)
            .map(x => ({ paymentMethodId: x.method.id, mode: x.cfg.mode, options: x.cfg.options }));
        if (configs.length)
            await this.replaceMethodConfigs(ctx, profile.id, configs);
        return (await this.findOne(ctx, profile.id));
    }
    /**
     * 渠道实际生效的支付方式（C 端展示口径）：
     * - 租户存在支付档案（含停用）→ 只取「启用」的租户档案并集（全部停用即返回空，尊重租户决定）；
     * - 租户没有任何支付档案（存量未迁移）→ 回退全局微信支付档案；仍为空则回退渠道全部启用方式。
     * 档案里的方式按 code 映射到当前渠道已挂载的支付方式，避免跨渠道 method id 不一致。
     */
    async resolveEffectivePaymentMethods(ctx) {
        const tenantProfiles = await this.findTenantProfiles(ctx);
        const channelMethods = await this.getChannelPaymentMethods(ctx, ctx.channelId);
        const byCode = new Map(channelMethods.map(m => [m.code, m]));
        const build = (profiles) => {
            var _a, _b, _c, _d, _e, _f, _g;
            const seen = new Set();
            const out = [];
            for (const p of profiles) {
                const cfgs = ((_a = p.methodConfigs) !== null && _a !== void 0 ? _a : []);
                for (const pm of ((_b = p.paymentMethods) !== null && _b !== void 0 ? _b : [])) {
                    const m = byCode.get(pm.code);
                    if (!m || seen.has(m.code))
                        continue;
                    seen.add(m.code);
                    const cfg = cfgs.find(c => String(c.paymentMethodId) === String(pm.id));
                    out.push({
                        id: m.id,
                        code: m.code,
                        mode: (_c = cfg === null || cfg === void 0 ? void 0 : cfg.mode) !== null && _c !== void 0 ? _c : 'installment',
                        options: (cfg === null || cfg === void 0 ? void 0 : cfg.mode) === 'installment' ? (_d = cfg.options) !== null && _d !== void 0 ? _d : null : null,
                        name: (_g = (_f = (_e = m.translations) === null || _e === void 0 ? void 0 : _e[0]) === null || _f === void 0 ? void 0 : _f.name) !== null && _g !== void 0 ? _g : m.code,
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
            global.methodConfigs = await this.getMethodConfigsByProfile(ctx, global.id);
            const resolved = build([global]);
            if (resolved.length > 0)
                return resolved;
        }
        return channelMethods.map(m => {
            var _a, _b, _c;
            return ({
                id: m.id,
                code: m.code,
                mode: 'installment',
                options: null,
                name: (_c = (_b = (_a = m.translations) === null || _a === void 0 ? void 0 : _a[0]) === null || _b === void 0 ? void 0 : _b.name) !== null && _c !== void 0 ? _c : m.code,
            });
        });
    }
    /**
     * 幂等确保三张全局支付档案存在：微信支付 / 余额支付 / 货到付款。
     * 超级管理员维护，租户通过「从全局导入」生成本店档案并决定是否启用。
     */
    async ensureGlobalPaymentProfiles(ctx) {
        const repo = this.connection.getRepository(ctx, payment_profile_entity_1.PaymentProfile);
        const allMethods = await this.connection
            .getRepository(ctx, 'PaymentMethod')
            .createQueryBuilder('pm')
            .leftJoinAndSelect('pm.translations', 't')
            .where('pm.enabled = :enabled', { enabled: true })
            .getMany();
        let counts = [];
        try {
            counts = await repo.manager.query(`select pm.id as id, pm.code as code, count(j."channelId") as cnt
                 from payment_method pm
                 left join payment_method_channels_channel j on j."paymentMethodId" = pm.id
                 where pm.enabled = true
                 group by pm.id, pm.code`);
        }
        catch (_a) {
            counts = [];
        }
        const countById = new Map();
        for (const r of counts)
            countById.set(String(r.id), Number(r.cnt || 0));
        const pickMethod = (code) => {
            const list = allMethods.filter(m => m.code === code);
            if (!list.length)
                return undefined;
            return list.sort((a, b) => { var _a, _b; return ((_a = countById.get(String(b.id))) !== null && _a !== void 0 ? _a : 0) - ((_b = countById.get(String(a.id))) !== null && _b !== void 0 ? _b : 0); })[0];
        };
        const ensureProfile = async (code, name, description, methodCodes) => {
            var _a;
            const methods = methodCodes.map(pickMethod).filter(Boolean);
            if (!methods.length)
                return;
            let profile = await repo.findOne({ where: { code }, relations: ['paymentMethods'] });
            if (!profile) {
                profile = new payment_profile_entity_1.PaymentProfile({
                    name,
                    description,
                    code,
                    isGlobal: true,
                    enabled: true,
                    isTenantDefault: false,
                    ownerChannelId: null,
                });
                profile.channels = [ctx.channel];
                await repo.save(profile);
                await repo
                    .createQueryBuilder()
                    .relation(payment_profile_entity_1.PaymentProfile, 'paymentMethods')
                    .of(profile.id)
                    .add(methods.map(m => String(m.id)));
                return;
            }
            const existing = (_a = profile.paymentMethods) !== null && _a !== void 0 ? _a : [];
            const existingCodes = new Set(existing.map(m => m.code));
            const missing = methods.some(m => !existingCodes.has(m.code));
            if (profile.isGlobal !== true ||
                profile.enabled !== true ||
                profile.name !== name ||
                profile.description !== description) {
                // 不用 save(profile) 直接回写 ManyToMany（已存在 join 行会触发重复主键），
                // 基础字段用 update，缺失的方法用 relation add 补齐。
                await repo.update(profile.id, {
                    isGlobal: true,
                    ownerChannelId: null,
                    name,
                    description,
                    enabled: true,
                });
            }
            if (missing) {
                const addIds = methods
                    .filter(m => !existingCodes.has(m.code))
                    .map(m => String(m.id));
                if (addIds.length) {
                    await repo
                        .createQueryBuilder()
                        .relation(payment_profile_entity_1.PaymentProfile, 'paymentMethods')
                        .of(profile.id)
                        .add(addIds);
                }
            }
        };
        await ensureProfile(exports.GLOBAL_PAYMENT_PROFILE_CODES.wechat, '微信支付', '微信支付（小程序 / 公众号 JSAPI / H5）', exports.WECHAT_PAYMENT_CODES);
        await ensureProfile(exports.GLOBAL_PAYMENT_PROFILE_CODES.balance, '余额支付', '使用账户余额支付', ['balance-pay']);
        await ensureProfile(exports.GLOBAL_PAYMENT_PROFILE_CODES.cod, '货到付款', '货到付款（含门店收银）', ['cash-on-delivery', 'cod-payment-template']);
    }
    /**
     * 为指定租户幂等开通默认微信支付方案（本店档案，enabled=true）。
     * 已存在（即使被租户停用）不覆盖，尊重租户开关。
     */
    async ensureTenantWechatProfile(ctx, channelId) {
        const repo = this.connection.getRepository(ctx, payment_profile_entity_1.PaymentProfile);
        const code = `${exports.GLOBAL_PAYMENT_PROFILE_CODES.wechat}-c${channelId}`;
        const existing = await repo.findOne({
            where: { isGlobal: false, ownerChannelId: channelId, code },
            relations: ['paymentMethods'],
        });
        if (existing)
            return;
        const channelMethods = await this.getChannelPaymentMethods(ctx, channelId);
        const byCode = new Map(channelMethods.map(m => [m.code, m]));
        const allMethods = await this.connection
            .getRepository(ctx, 'PaymentMethod')
            .createQueryBuilder('pm')
            .leftJoinAndSelect('pm.translations', 't')
            .where('pm.enabled = :enabled', { enabled: true })
            .getMany();
        const toAttach = [];
        const selected = [];
        for (const methodCode of exports.WECHAT_PAYMENT_CODES) {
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
        if (!selected.length)
            return;
        if (toAttach.length) {
            try {
                await this.paymentMethodService.assignPaymentMethodsToChannel(ctx, {
                    channelId,
                    paymentMethodIds: toAttach,
                });
            }
            catch (_a) {
                // 挂载失败不阻塞：已有可用方式仍可创建档案
            }
        }
        const channel = await this.connection
            .getRepository(ctx, core_1.Channel)
            .findOne({ where: { id: channelId } });
        const hasDefault = await repo.findOne({
            where: { isGlobal: false, ownerChannelId: channelId, isTenantDefault: true },
        });
        const profile = new payment_profile_entity_1.PaymentProfile({
            name: '微信支付',
            description: '微信支付（小程序 / 公众号 JSAPI / H5）',
            code,
            isGlobal: false,
            enabled: true,
            isTenantDefault: !hasDefault,
            ownerChannelId: channelId,
        });
        profile.channels = channel ? [channel] : [];
        profile.paymentMethods = selected.map(m => ({ id: m.id }));
        await repo.save(profile);
    }
    /** 为全部渠道补齐默认微信支付方案（幂等） */
    async ensureTenantWechatProfilesForAllChannels(ctx) {
        const channels = await this.connection.getRepository(ctx, core_1.Channel).find({});
        for (const channel of channels) {
            await this.ensureTenantWechatProfile(ctx, channel.id);
        }
    }
    /**
     * 解析变体绑定的档案集合（含默认回退）：
     * - 变体绑定的档案若已停用（enabled=false），视为未绑定，回退到租户默认档案；
     * - 回退命中（含租户默认）同样排除停用档案（见 getTenantDefault）；
     * - 返回去重后的有效档案 id 列表，供交集/匹配使用，保证停用档案不参与变体绑定匹配。
     */
    async resolveEffectiveProfileIds(ctx, profileIds) {
        var _a;
        const seen = new Set();
        const result = [];
        for (const pid of profileIds) {
            const profile = await this.findOne(ctx, pid);
            let effective = (profile === null || profile === void 0 ? void 0 : profile.enabled) === false
                ? (_a = (await this.getTenantDefault(ctx))) === null || _a === void 0 ? void 0 : _a.id
                : pid;
            if (effective == null)
                continue;
            const key = String(effective);
            if (seen.has(key))
                continue;
            seen.add(key);
            result.push(effective);
        }
        return result;
    }
    async getMethodConfigsByProfile(ctx, profileId) {
        return this.connection
            .getRepository(ctx, payment_profile_method_entity_1.PaymentProfileMethod)
            .find({ where: { profileId: String(profileId) } });
    }
    /**
     * 为列表查询批量填充 methodConfigs，避免 schema 非空字段返回 null 导致查询整体失败。
     */
    async attachMethodConfigs(ctx, items) {
        var _a;
        if (!items.length)
            return;
        const ids = items.map(i => String(i.id));
        const rows = await this.connection
            .getRepository(ctx, payment_profile_method_entity_1.PaymentProfileMethod)
            .find({ where: { profileId: (0, typeorm_1.In)(ids) } });
        const byProfile = new Map();
        for (const r of rows) {
            const k = r.profileId;
            if (!byProfile.has(k))
                byProfile.set(k, []);
            byProfile.get(k).push(r);
        }
        for (const item of items) {
            item.methodConfigs = (_a = byProfile.get(String(item.id))) !== null && _a !== void 0 ? _a : [];
        }
    }
};
exports.PaymentProfileService = PaymentProfileService;
exports.PaymentProfileService = PaymentProfileService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [core_1.TransactionalConnection,
        core_1.PaymentMethodService])
], PaymentProfileService);
/**
 * 支付档案「全局属性」权限校验（与配送档案同口径，纯函数便于单测）。
 * - 仅超级管理员可创建全局档案 / 修改 isGlobal / 删除全局档案；
 * - 租户可创建/修改/删除本店档案，但不能把本店档案改成全局。
 */
function assertPaymentProfileGlobalPermissions(ctx, action, profile, input, target) {
    const isSuper = ctx.userHasPermissions([core_1.Permission.SuperAdmin]);
    if (action === 'create') {
        if ((input === null || input === void 0 ? void 0 : input.isGlobal) === true && !isSuper) {
            throw new core_1.UserInputError('仅超级管理员可创建全局档案');
        }
        return;
    }
    if (action === 'update') {
        if ((input === null || input === void 0 ? void 0 : input.isGlobal) !== undefined && (input === null || input === void 0 ? void 0 : input.isGlobal) !== (target === null || target === void 0 ? void 0 : target.isGlobal) && !isSuper) {
            throw new core_1.UserInputError('仅超级管理员可修改全局属性');
        }
        return;
    }
    if (action === 'delete') {
        if ((target === null || target === void 0 ? void 0 : target.isGlobal) === true && !isSuper) {
            throw new core_1.UserInputError('仅超级管理员可删除全局档案');
        }
    }
}
//# sourceMappingURL=payment-profile.service.js.map