import { Customer, CustomerService, RequestContext, TransactionalConnection } from '@vendure/core';
import { RiderOpsService } from './rider-ops.service';
import { FeishuConfigService } from './feishu/feishu.config';
import { type RiderCompliancePatch, type RiderComplianceResult } from './rider-compliance';
/** 飞书 open_id 反查骑手的五态结果：
 * - unbound：没有任何 Customer 绑定该 open_id
 * - legacyBinding：同 open_id 有绑定，但缺少 appId 或来自其他飞书应用（open_id 应用维度不同，视为失效）
 * - conflict：同应用下多条绑定（历史脏数据），不猜身份
 * - notApproved：已绑定但未过审/已停用
 * - ok：可执行抢单
 */
export type FeishuRiderResolution = {
    kind: 'unbound';
} | {
    kind: 'legacyBinding';
} | {
    kind: 'conflict';
} | {
    kind: 'notApproved';
    customer: Customer;
} | {
    kind: 'ok';
    customer: Customer;
};
export declare class RiderService {
    private connection;
    private customerService;
    private riderOps;
    /** 骑手飞书应用凭证：绑定未显式传 appId 时取环境变量里的骑手应用 appId */
    private feishuConfig?;
    constructor(connection: TransactionalConnection, customerService: CustomerService, riderOps: RiderOpsService, 
    /** 骑手飞书应用凭证：绑定未显式传 appId 时取环境变量里的骑手应用 appId */
    feishuConfig?: FeishuConfigService | undefined);
    /** 当前登录顾客；未登录或无对应顾客一律 ForbiddenError。 */
    private requireCustomer;
    applyRider(ctx: RequestContext, input: {
        realName: string;
        studentNo: string;
        campus: string;
        idImg?: string;
        studentCardImg?: string;
        healthCertImg?: string;
    }): Promise<{
        status: string;
    }>;
    /** 平台审核（超管）：跨渠道查看/审核骑手申请；店铺角色仍按渠道隔离 */
    private isPlatformAuditor;
    /** 骑手归属渠守卫：Customer 的渠道是多对多，必须 join customer.channels。
     * 否则 A 店审核员可按 customerId 查看/停用 B 店骑手（含学号、证件照）。
     * 平台超管不受渠道限制（方案 A：骑手审核平台化）。 */
    assertCustomerInChannel(ctx: RequestContext, customerId: number): Promise<void>;
    setRiderStatus(ctx: RequestContext, customerId: number, status: 'approved' | 'suspended' | 'none'): Promise<{
        status: "approved" | "none" | "suspended";
    }>;
    /** 驻点骑手标签（P2-4）：空值清除，用于排班缺口统计与调度驻点匹配 */
    setStationPoint(ctx: RequestContext, customerId: number, point?: string | null): Promise<{
        customerId: string;
        stationPoint: string | null;
    }>;
    /** 骑手角色（后台选定，可多选）：owned=邻达帮骑手（自营快递）、campus=拾光传信者（校园段运力）。
     * 空数组即清除；同一账号可同时具备两种角色（CSV 落库，顺序按入参去重）。 */
    setRiderRoles(ctx: RequestContext, customerId: number, roles: string[]): Promise<{
        customerId: string;
        roles: string[];
    }>;
    /** 回收某骑手名下在途任务回大厅（单条条件写，避免逐单先读后写）。
     *  仅活跃流转态 + 仍指派本人 + 未取消的单被重置；已送达/异常终态不受影响。 */
    private reclaimActiveTasks;
    /** 飞书 open_id → 骑手 Customer。open_id 是应用维度的，必须与骑手应用的 appId 一起匹配：
     * 缺 appId（历史 A 方案绑定）或来自其他应用的一律视为失效，提示运营重绑，绝不静默当成有效。 */
    resolveFeishuRider(openId: string, appId?: string): Promise<FeishuRiderResolution>;
    /** 运营绑定/解绑骑手飞书身份：openId 为空即解绑（可反复重绑，不是一次性绑定）。
     * appId 缺省取环境变量 FEISHU_RIDER_APP_ID，确保「应用 + open_id」成对落库。 */
    setFeishuBinding(ctx: RequestContext, customerId: number, openId?: string | null, appId?: string | null): Promise<boolean>;
    /** 骑手基础资格：已登录 + 顾客存在 + 审核通过。
     *  用于「在途履约」类接口（我的任务 / 导航 / 路线规划 / 联系顾客 / 取货送达 / 转单 / 异常上报 / 钱包 / 大厅查看）：
     *  信用分与合规只决定能否「接新单」，不能把骑手已经接下的单卡死（否则扣分即等于无法送达）。 */
    requireApprovedRider(ctx: RequestContext): Promise<Customer>;
    /** 可接新单资格：审核通过 + 信用分≥60 + 合规未阻断。
     *  只用于接新单入口（抢单 / 批量接单 / 接自营单 / 预约接力 / 上线）；
     *  在途履约请用 requireApprovedRider。 */
    assertApprovedRider(ctx: RequestContext): Promise<Customer>;
    myRiderProfile(ctx: RequestContext): Promise<{
        customerId: import("@vendure/core").ID;
        riderStatus: any;
        riderRealName: any;
        riderStudentNo: any;
        riderCampus: any;
        riderCredit: any;
        riderRoles: string[];
        riderIdImg: any;
        riderStudentCardImg: any;
        riderHealthCertImg: any;
        riderHasInsurance: boolean;
        compliance: RiderComplianceResult;
        riderHealthCertExpiry: any;
        riderInsuranceExpiry: any;
    }>;
    /** P2-5 平台审核：登记/更新骑手合规资料（健康证 / 保险 / 背调），返回最新合规判定 */
    updateCompliance(ctx: RequestContext, customerId: number, input: RiderCompliancePatch): Promise<RiderComplianceResult & {
        customerId: number;
    }>;
    /** 骑手上下线开关 + 心跳：大厅轮询页每 15s 调 online=true 即续命 */
    setOnline(ctx: RequestContext, online: boolean): Promise<{
        online: boolean;
    }>;
    /**
     * 按 riderStatus 查询入驻申请列表。
     * 方案 A：平台超管跨渠道可见（骑手是全平台运力，不该因运营当前所选店铺而看不到）；
     * 店铺审核员仍按 customer.channels 隔离。
     * customFields 为嵌入式物理列，QueryBuilder 用 embedded 路径
     * customer.customFields.riderStatus（与 delivery-plugin 的 order.customFields.* 写法一致）。
     * F8 分页：skip/take 由前端传参，take 缺省 200 兜底防全量。
     */
    listApplications(ctx: RequestContext, status: string, skip?: number, take?: number): Promise<{
        items: Customer[];
        total: number;
    }>;
}
