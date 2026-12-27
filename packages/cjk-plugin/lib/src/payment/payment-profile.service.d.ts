import { ID, ListQueryOptions, PaginatedList, PaymentMethodService, RequestContext, TransactionalConnection } from '@vendure/core';
import { PaymentProfile } from './payment-profile.entity';
/** 全局支付档案固定 code（超级管理员维护，租户导入来源） */
export declare const GLOBAL_PAYMENT_PROFILE_CODES: {
    readonly wechat: "wechatpay-global";
    readonly balance: "balance-pay-global";
    readonly cod: "cod-global";
};
/** 微信支付全局方案的方法顺序：小程序 → 公众号 JSAPI → H5（与 C 端兜底链一致） */
export declare const WECHAT_PAYMENT_CODES: string[];
export declare class PaymentProfileService {
    private connection;
    private paymentMethodService;
    constructor(connection: TransactionalConnection, paymentMethodService: PaymentMethodService);
    findAll(ctx: RequestContext, options?: ListQueryOptions<PaymentProfile>): Promise<PaginatedList<PaymentProfile>>;
    findOne(ctx: RequestContext, id: ID): Promise<PaymentProfile | undefined>;
    findByCode(ctx: RequestContext, code: string): Promise<PaymentProfile | undefined>;
    create(ctx: RequestContext, input: any): Promise<PaymentProfile>;
    update(ctx: RequestContext, input: any): Promise<PaymentProfile>;
    delete(ctx: RequestContext, id: ID): Promise<void>;
    assignToVariants(ctx: RequestContext, variantIds: ID[], profileId: ID): Promise<void>;
    getIntersectedPaymentMethods(ctx: RequestContext, profileIds: ID[]): Promise<Array<{
        id: ID;
        code: string;
    }>>;
    /**
     * 按交集 id 查询完整 PaymentMethod 实体（供 Shop API 返回完整字段）
     * PaymentMethod 是 translatable 实体，需 join translations 加载 name
     */
    findPaymentMethodsByIds(ctx: RequestContext, ids: ID[]): Promise<any[]>;
    getIntersectedInstallmentOptions(ctx: RequestContext, profileIds: ID[]): Promise<Record<string, any> | null>;
    private replaceMethodConfigs;
    setTenantDefault(ctx: RequestContext, id: any): Promise<void>;
    getTenantDefault(ctx: RequestContext): Promise<PaymentProfile | undefined>;
    /**
     * 全局微信支付兜底档案：租户未配置自己的默认支付档案时使用。
     * 约定 code = `wechatpay-global`（后台“微信支付”全局档案）。
     */
    findGlobalFallback(ctx: RequestContext): Promise<PaymentProfile | undefined>;
    /** 本租户自建支付档案（含停用，按需过滤） */
    findTenantProfiles(ctx: RequestContext): Promise<PaymentProfile[]>;
    /** 当前渠道已挂载且启用的支付方式（含翻译 name） */
    getChannelPaymentMethods(ctx: RequestContext, channelId?: ID): Promise<any[]>;
    /**
     * 租户从全局支付档案导入一份本店档案（可编辑、可停用/启用、可设默认）。
     * 方法按 code 映射到当前渠道已挂载的支付方式；重复导入幂等返回已导入档案。
     */
    importGlobalProfile(ctx: RequestContext, globalProfileId: ID): Promise<PaymentProfile>;
    /**
     * 渠道实际生效的支付方式（C 端展示口径）：
     * - 租户存在支付档案（含停用）→ 只取「启用」的租户档案并集（全部停用即返回空，尊重租户决定）；
     * - 租户没有任何支付档案（存量未迁移）→ 回退全局微信支付档案；仍为空则回退渠道全部启用方式。
     * 档案里的方式按 code 映射到当前渠道已挂载的支付方式，避免跨渠道 method id 不一致。
     */
    resolveEffectivePaymentMethods(ctx: RequestContext): Promise<any[]>;
    /**
     * 幂等确保三张全局支付档案存在：微信支付 / 余额支付 / 货到付款。
     * 超级管理员维护，租户通过「从全局导入」生成本店档案并决定是否启用。
     */
    ensureGlobalPaymentProfiles(ctx: RequestContext): Promise<void>;
    /**
     * 为指定租户幂等开通默认微信支付方案（本店档案，enabled=true）。
     * 已存在（即使被租户停用）不覆盖，尊重租户开关。
     */
    ensureTenantWechatProfile(ctx: RequestContext, channelId: ID): Promise<void>;
    /** 为全部渠道补齐默认微信支付方案（幂等） */
    ensureTenantWechatProfilesForAllChannels(ctx: RequestContext): Promise<void>;
    /**
     * 解析变体绑定的档案集合（含默认回退）：
     * - 变体绑定的档案若已停用（enabled=false），视为未绑定，回退到租户默认档案；
     * - 回退命中（含租户默认）同样排除停用档案（见 getTenantDefault）；
     * - 返回去重后的有效档案 id 列表，供交集/匹配使用，保证停用档案不参与变体绑定匹配。
     */
    resolveEffectiveProfileIds(ctx: RequestContext, profileIds: ID[]): Promise<ID[]>;
    getMethodConfigsByProfile(ctx: RequestContext, profileId: any): Promise<any[]>;
    /**
     * 为列表查询批量填充 methodConfigs，避免 schema 非空字段返回 null 导致查询整体失败。
     */
    private attachMethodConfigs;
}
/**
 * 支付档案「全局属性」权限校验（与配送档案同口径，纯函数便于单测）。
 * - 仅超级管理员可创建全局档案 / 修改 isGlobal / 删除全局档案；
 * - 租户可创建/修改/删除本店档案，但不能把本店档案改成全局。
 */
export declare function assertPaymentProfileGlobalPermissions(ctx: RequestContext, action: 'create' | 'update' | 'delete', profile: {
    isGlobal: boolean;
} | undefined, input: Partial<any> | undefined, target: {
    isGlobal: boolean;
} | undefined): void;
