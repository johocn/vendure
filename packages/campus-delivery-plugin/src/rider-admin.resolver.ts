import { Args, Int, Mutation, Query, Resolver } from '@nestjs/graphql';
import { Allow, Ctx, ID, RequestContext, UserInputError } from '@vendure/core';
import { RiderService } from './rider.service';
import { CampusPermissions } from './permissions';
import { RiderCreditService } from './rider-credit.service';
import { RiderWalletService } from './rider-wallet.service';
import type { RiderCompliancePatch } from './rider-compliance';

@Resolver()
export class RiderAdminResolver {
    constructor(
        private riderService: RiderService,
        private wallet: RiderWalletService,
        private credit: RiderCreditService,
    ) {}

    /** 骑手入驻申请列表（F8 分页：返回 { items, total }） */
    @Query()
    @Allow(CampusPermissions.CampusAuditRider as any)
    async riderApplications(
        @Ctx() ctx: RequestContext,
        @Args('status') status: string,
        @Args('skip', { nullable: true }) skip?: number,
        @Args('take', { nullable: true }) take?: number,
    ) {
        return this.riderService.listApplications(ctx, status, skip, take);
    }

    @Mutation()
    @Allow(CampusPermissions.CampusAuditRider as any)
    async campusSetRiderStatus(
        @Ctx() ctx: RequestContext,
        @Args('customerId') customerId: ID,
        @Args('status') status: 'approved' | 'suspended' | 'none',
    ) {
        return this.riderService.setRiderStatus(ctx, Number(customerId), status);
    }

    /** 绑定/解绑骑手飞书身份：openId 为空即解绑；可反复重绑（不是一次性绑定）。
     * open_id 是飞书应用维度标识，必须与 appId 成对绑定；appId 缺省取骑手应用环境变量。
     * 抢单回调按「appId + open_id」反查 Customer，绑定错人时运营先解绑再绑正确账号。 */
    @Mutation()
    @Allow(CampusPermissions.CampusAuditRider as any)
    async campusSetRiderFeishuBinding(
        @Ctx() ctx: RequestContext,
        @Args('customerId') customerId: ID,
        @Args('openId', { nullable: true }) openId?: string,
        @Args('appId', { nullable: true }) appId?: string,
    ) {
        return this.riderService.setFeishuBinding(ctx, Number(customerId), openId, appId);
    }

    /** 驻点骑手标签（P2-4）：point 为空即清除 */
    @Mutation()
    @Allow(CampusPermissions.CampusAuditRider as any)
    async campusSetRiderStation(
        @Ctx() ctx: RequestContext,
        @Args('customerId') customerId: ID,
        @Args('point', { nullable: true }) point?: string,
    ) {
        return this.riderService.setStationPoint(ctx, Number(customerId), point);
    }

    /** 骑手角色（后台选定，可多选）：owned=邻达帮骑手、campus=拾光传信者；空数组清除 */
    @Mutation()
    @Allow(CampusPermissions.CampusAuditRider as any)
    async campusSetRiderRoles(
        @Ctx() ctx: RequestContext,
        @Args('customerId') customerId: ID,
        @Args('roles', { type: () => [String] }) roles: string[],
    ) {
        return this.riderService.setRiderRoles(ctx, Number(customerId), roles ?? []);
    }

    /** P2-5 骑手合规：登记/更新健康证、保险、背调，返回最新合规判定 */
    @Mutation()
    @Allow(CampusPermissions.CampusAuditRider as any)
    async campusUpdateRiderCompliance(
        @Ctx() ctx: RequestContext,
        @Args('customerId') customerId: ID,
        @Args('input') input: RiderCompliancePatch,
    ) {
        return this.riderService.updateCompliance(ctx, Number(customerId), input);
    }

    /** 人工调整骑手信用分（运营纠错 / 申诉补偿）：delta 可正可负，绝对值 ≤100，理由必填并落流水。
     *  调整只影响「能否接新单」，在途单的配送/导航/联系顾客不受影响。 */
    @Mutation()
    @Allow(CampusPermissions.CampusAuditRider as any)
    async campusAdjustRiderCredit(
        @Ctx() ctx: RequestContext,
        @Args('customerId') customerId: ID,
        @Args('delta', { type: () => Int }) delta: number,
        @Args('reason') reason: string,
    ) {
        const value = Math.trunc(Number(delta));
        if (!Number.isFinite(value) || value === 0 || Math.abs(value) > 100) {
            throw new UserInputError('调整分值需为 -100~100 之间的非零整数');
        }
        const text = String(reason ?? '').trim();
        if (!text) throw new UserInputError('请填写调整理由');
        if (text.length > 60) throw new UserInputError('调整理由不能超过 60 字');
        // 与审核/停用同口径的渠道隔离（平台超管不受限）
        await this.riderService.assertCustomerInChannel(ctx, Number(customerId));
        const credit = await this.credit.manualAdjust(ctx, Number(customerId), value, text);
        return { customerId: String(customerId), credit, delta: value };
    }

    /** 骑手提现申请列表（status=ALL/PENDING/PAID/REJECTED）。
     * 钱包为平台级（余额跨渠道汇总），列表按设计不限定店铺渠道；审核权限 CampusAuditRider。 */
    @Query()
    @Allow(CampusPermissions.CampusAuditRider as any)
    async riderWithdrawals(
        @Ctx() ctx: RequestContext,
        @Args('status', { nullable: true }) status?: string,
        @Args('skip', { nullable: true }) skip?: number,
        @Args('take', { nullable: true }) take?: number,
    ) {
        return this.wallet.adminList(ctx, status, skip, take);
    }

    /** 通过：标记 PAID + 登记打款流水号/凭证（金额已在申请时冻结扣减） */
    @Mutation()
    @Allow(CampusPermissions.CampusAuditRider as any)
    async approveRiderWithdraw(
        @Ctx() ctx: RequestContext,
        @Args('id') id: ID,
        @Args('remark', { nullable: true }) remark?: string,
        @Args('payoutRef', { nullable: true }) payoutRef?: string,
        @Args('payoutProof', { nullable: true }) payoutProof?: string,
    ) {
        return this.wallet.adminApprove(ctx, id, remark, payoutRef, payoutProof);
    }

    /** 驳回：状态 REJECTED 并退回冻结金额 */
    @Mutation()
    @Allow(CampusPermissions.CampusAuditRider as any)
    async rejectRiderWithdraw(
        @Ctx() ctx: RequestContext,
        @Args('id') id: ID,
        @Args('remark', { nullable: true }) remark?: string,
    ) {
        return this.wallet.adminReject(ctx, id, remark);
    }

    /** 打款失败回退：PAID → FAILED，退回冻结金额（转账被退回/账号错误时使用） */
    @Mutation()
    @Allow(CampusPermissions.CampusAuditRider as any)
    async campusMarkWithdrawFailed(
        @Ctx() ctx: RequestContext,
        @Args('id') id: ID,
        @Args('reason') reason: string,
    ) {
        return this.wallet.adminMarkFailed(ctx, id, reason);
    }
}
