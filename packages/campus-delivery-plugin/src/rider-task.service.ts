import { Injectable, Logger } from '@nestjs/common';
import {
    ForbiddenError,
    ID,
    Order,
    OrderService,
    RequestContext,
    TransactionalConnection,
    UserInputError,
    Customer,
} from '@vendure/core';
import { getCouponBalancePort } from '@vendure/coupon-plugin';
import { CampusBuilding } from './campus-building.entity';
import { CampusFulfillmentConfig } from './campus-fulfillment-config.entity';
import { CampusDedupeService } from './campus-dedupe.service';
import { CampusNotifyService } from './campus-notify.service';
import { ERRAND_TIP_SURCHARGE_DESC } from './errand.service';
import { FeishuNotifyService } from './feishu/feishu-notify.service';
import { isHandoverCodeExpired, generateHandoverCode } from './handover-code';
import { HallService } from './hall.service';
import { PrivacyNumberService } from './privacy-number.service';
import { lateAttribution } from './relay-reservation.service';
import { CREDIT_COMPLETE, RiderCreditService } from './rider-credit.service';
import { RiderEarning } from './rider-earning.entity';
import { chinaDayRange, computeRiderIncentive, parseRiderIncentive } from './rider-incentive';
import { RiderService } from './rider.service';
import { CodCollectionService } from './cod-receipt.service';
import { ThirdPartyDeliveryService } from './third-party-delivery.service';
import { CampusRoutePlanService } from './campus-route-plan.service';
import { estimateTravelMinutes } from './delivery-eta';
import { tencentDistanceMatrix } from './tencent-distance-matrix';

/** 接力单交接等待补偿（分钟）：已派单未取货时，ETA 计入到点后的取货等待（P1-5 动态 ETA） */
const HANDOVER_WAIT_MIN = 3;

/** 任务列表缺路线序号时的惰性规划限频：规划失败（缺点/服务异常）不随 8s 轮询反复打导航接口 */
const ROUTE_SEQ_REFRESH_MS = 60_000;

/** 交接码连续错误上限 / 锁定时长（进程内计数，pm2 单实例足够）；有效期见 handover-code.ts */
const HANDOVER_MAX_FAILS = 5;
const HANDOVER_LOCK_MS = 10 * 60_000;
/** 真实路网 ETA 进程内缓存：防止 3s 快照轮询重复打地图接口 */
const ROAD_ETA_TTL_MS = 60_000;

/** 骑手异常上报类型白名单（与 H5 上报面板一致）：防任意字符串污染调度墙与追责记录 */
const EXCEPTION_TYPES = [
    'merchant_issue', 'no_recipient', 'food_spilled', 'other',
    // P1-6 交接争议：交接点丢餐 / 错拿（两段接力专属）
    'handover_lost', 'handover_wrong',
];

/** 球面直线距离（米），gcj02 下作为短距离估算足够 */
function haversineMeters(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
    const R = 6371000;
    const toRad = (d: number) => (d * Math.PI) / 180;
    const dLat = toRad(b.lat - a.lat);
    const dLng = toRad(b.lng - a.lng);
    const s =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(s));
}

@Injectable()
export class RiderTaskService {
    /** A3：骑手主动重发交接码的限频窗口（同单 3 分钟）；跨实例用 dedupe，未注入时退回进程内 Map */
    static readonly HANDOVER_RIDER_RESEND_MS = 3 * 60_000;

    /** 交接码连续错误计数 / 锁止截止时间（orderId 维度；M5 经 dedupe 跨实例，未注入时退回进程内 Map） */
    private handoverFails = new Map<number, number>();
    private handoverLockUntil = new Map<number, number>();
    /** 进程内重发限频（未注入 dedupe 时使用） */
    private riderResendAt = new Map<number, number>();
    /** 任务列表惰性路线规划限频（骑手 id 维度，防轮询重复计算） */
    private routeSeqAt = new Map<number, number>();
    /** 真实路网 ETA 缓存（orderId+模式，60s） */
    private roadEtaCache = new Map<string, { at: number; minutes: number }>();

    constructor(
        private connection: TransactionalConnection,
        private riderService: RiderService,
        private credit: RiderCreditService,
        private hall: HallService,
        private notify: CampusNotifyService,
        private privacy: PrivacyNumberService,
        /** 自营单第一段交接（复用 completeFirstLeg 入厅/直送语义） */
        private thirdParty: ThirdPartyDeliveryService,
        private feishu?: FeishuNotifyService,
        /** M5 跨实例交接码防爆破（多实例下失败计数与锁止共享）；未注入退回进程内 Map */
        private dedupe?: CampusDedupeService,
        /** COD 现金收款台账；未注入时送达不做收款登记（降级） */
        private codCollection?: CodCollectionService,
        /** 送达后补 Vendure 履约单（订单状态需与履约一致）；未注入则跳过 */
        private orderService?: OrderService,
        /** 多单路线：任务列表按取送序号排序，缺序号时惰性规划一次并回写 */
        private routePlan?: CampusRoutePlanService,
    ) {}

    /** 骑手侧顾客联系方式（号码保护）：仅本单骑手可查，真实号不出服务端。
     * 未开启号码保护时返回真实号（行为与旧版一致），前端统一用 display/callable 展示与拨号。 */
    async customerContact(ctx: RequestContext, orderId: ID) {
        const order = await this.assertOwner(ctx, orderId);
        const withCustomer = await this.connection.getRepository(ctx, Order).findOne({
            where: { id: order.id as any },
            relations: ['customer', 'shippingAddress'],
        });
        // 取货电话优先级：订单联系人电话（下单时填写，游客/校外单常只有这一个）→ 顾客账号手机号 → 收货地址电话。
        // 只看 customer.phoneNumber 会把「账号未绑手机但订单留了电话」的单误判成「顾客未留手机号」。
        const cf = (withCustomer?.customFields ?? {}) as any;
        const phone = String(cf.contactPhone ?? '').trim()
            || String(withCustomer?.customer?.phoneNumber ?? '').trim()
            || String((withCustomer?.shippingAddress as any)?.phone ?? '').trim()
            || null;
        // 号码保护配置按订单所属渠道解析（与 riderNav 同口径）：骑手端 token 可能回落到默认渠道，
        // 直接用 ctx.channelId 会取错渠道的隐私号开关/服务商配置。
        const orderChannelId = Number(((order as any).channels ?? [])[0]?.id ?? NaN);
        const channelId = Number.isFinite(orderChannelId) && orderChannelId > 0 ? orderChannelId : ctx.channelId;
        return this.privacy.resolve(ctx, {
            channelId,
            orderCode: withCustomer?.code ?? order.code,
            phone,
        });
    }

    /** 送达前 COD 应收金额（单位：分）：仅本单骑手可查；非 COD 单 required=false、amount=0 */
    async codInfo(ctx: RequestContext, orderId: ID) {
        const order = await this.assertOwner(ctx, orderId);
        if (!this.codCollection) return { required: false, amount: 0 };
        return this.codCollection.pendingCash(ctx, order.id as number);
    }

    /** 订单骑手卡信息：C 端订单跟踪轮询用。未指派返回 null。
     * 位置（plan 2.2）：仅配送中（assigned/in_progress）返回，送达/异常/转单不暴露（隐私）。
     * 跟踪页：附带目标楼栋坐标与直线距离/ETA（楼栋无坐标时均为 null，前端降级）。
     * 归属校验：仅下单人本人可查（原实现可越权读任意订单骑手位置）。 */
    async orderRider(ctx: RequestContext, orderId: ID) {
        if (!ctx.activeUserId) throw new ForbiddenError();
        const order = await this.connection
            .getRepository(ctx, Order)
            .findOne({ where: { id: orderId as any }, relations: ['customer'] });
        if (!order) return null;
        // Customer 实体无 userId 标量属性（user 关系 eager），归属比对取 user.id
        if (order.customer?.user?.id !== ctx.activeUserId) throw new ForbiddenError();
        const cf = (order.customFields ?? {}) as any;
        const riderId = Number(cf.deliveryStaffId ?? NaN);
        if (!riderId) return null;
        const rider = await this.connection.getRepository(ctx, Customer).findOne({ where: { id: riderId } });
        if (!rider) return null;
        const rcf = (rider.customFields ?? {}) as any;
        const locating = cf.deliveryStatus === 'assigned' || cf.deliveryStatus === 'in_progress';
        // 显式判空：Number(null) === 0 会把「从未上报」误判为 (0,0)
        const hasReport = cf.riderLat != null && cf.riderLng != null;
        const lat = hasReport ? Number(cf.riderLat) : NaN;
        const lng = hasReport ? Number(cf.riderLng) : NaN;
        const location = locating && Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;

        const buildingId = Number(cf.buildingId ?? NaN);
        let destination: { name: string; detail: string | null; lat: number; lng: number } | null = null;
        if (buildingId) {
            const building = await this.connection
                .getRepository(ctx, CampusBuilding)
                .findOne({ where: { id: buildingId as any } });
            if (building && building.lat != null && building.lng != null) {
                destination = {
                    name: building.name,
                    detail: building.detail ?? null,
                    lat: Number(building.lat),
                    lng: Number(building.lng),
                };
            }
        }
        const distanceMeters = location && destination ? Math.round(haversineMeters(location, destination)) : null;
        // P0 ETA：真实路网距离（腾讯骑行矩阵）+ 楼栋缓冲；接口失败回退直线 × 绕行系数
        let etaMinutes = distanceMeters == null
            ? null
            : await this.roadEtaMinutes(
                `direct:${order.id}`,
                [location!, destination!],
                distanceMeters,
            );
        // P1-5 接力动态 ETA：第二段骑手已派单但尚未取货时，剩余路程 = 骑手→交接点 + 交接点→楼栋，
        // 另加交接等待补偿；已取货则沿用骑手→楼栋的实时位置 ETA。
        const relay = cf.fulfillmentRoute === 'R1' || cf.fulfillmentRoute === 'R2';
        let relayStage: string | null = relay ? 'to_user' : null;
        const hpLat = Number(cf.handoverPointLat);
        const hpLng = Number(cf.handoverPointLng);
        const hasHandoverPoint = Number.isFinite(hpLat) && Number.isFinite(hpLng) && !(hpLat === 0 && hpLng === 0);
        if (relay && cf.deliveryStatus === 'assigned' && !cf.pickedUpAt && hasHandoverPoint) {
            relayStage = 'to_handover';
            if (location && destination) {
                const toPoint = haversineMeters(location, { lat: hpLat, lng: hpLng });
                const toUser = haversineMeters({ lat: hpLat, lng: hpLng }, destination);
                const total = Math.round(toPoint + toUser);
                // 已到交接点（<30m）只剩第二段 + 取货等待
                // 到交接点不含上楼缓冲，另加交接等待
                etaMinutes = (await this.roadEtaMinutes(
                    `relay:${order.id}`,
                    [location, { lat: hpLat, lng: hpLng }, destination],
                    total,
                    0,
                )) + HANDOVER_WAIT_MIN;
                return {
                    realName: rcf.riderRealName ?? '骑手',
                    credit: rcf.riderCredit ?? 100,
                    phone: null,
                    location,
                    destination,
                    distanceMeters: total,
                    etaMinutes,
                    deliveryStatus: cf.deliveryStatus ?? null,
                    relayStage,
                };
            }
        }

        return {
            realName: rcf.riderRealName ?? '骑手',
            credit: rcf.riderCredit ?? 100,
            // 隐私：骑手手机号不向顾客侧透出，与 resolver 契约「姓名+信用分，不含联系方式」保持一致
            phone: null,
            location,
            destination,
            distanceMeters,
            etaMinutes,
            deliveryStatus: cf.deliveryStatus ?? null,
            relayStage,
        };
    }

    /** 真实路网 ETA（腾讯骑行矩阵，60s 缓存）；测试环境/接口失败回退直线估算 */
    private async roadEtaMinutes(
        cacheKey: string,
        points: Array<{ lat: number; lng: number }>,
        fallbackMeters: number,
        entryBufferMin?: number,
    ): Promise<number> {
        const hit = this.roadEtaCache.get(cacheKey);
        if (hit && Date.now() - hit.at < ROAD_ETA_TTL_MS) return hit.minutes;
        let minutes = estimateTravelMinutes(fallbackMeters, { entryBufferMin });
        // 单测不请求外网，统一走直线兜底
        if (process.env.NODE_ENV !== 'test' && !process.env.VITEST) {
            try {
                // 坐标降精度到约 110m，减少移动过程中的重复请求（矩阵模块另有 3 分钟缓存）
                const rounded = points.map(p => ({
                    lat: Number(p.lat.toFixed(3)),
                    lng: Number(p.lng.toFixed(3)),
                }));
                const matrix = await tencentDistanceMatrix(rounded);
                let meters = 0;
                for (let i = 0; i + 1 < rounded.length; i++) {
                    const d = Number(matrix?.[i]?.[i + 1]);
                    if (!Number.isFinite(d) || d <= 0) {
                        meters = 0;
                        break;
                    }
                    meters += d;
                }
                // 路网距离不再乘绕行系数
                if (meters > 0) minutes = estimateTravelMinutes(meters, { detourFactor: 1, entryBufferMin });
            } catch {
                // 地图接口异常：保留直线兜底，不阻断跟踪页
            }
        }
        this.roadEtaCache.set(cacheKey, { at: Date.now(), minutes });
        return minutes;
    }

    /** 骑手位置上报：本人订单 + 仅 assigned/in_progress 可写（plan 2.2，5s/次）。 */
    async reportLocation(ctx: RequestContext, orderId: ID, lat: number, lng: number) {
        if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
            throw new UserInputError('位置坐标不合法');
        }
        const order = await this.assertOwner(ctx, orderId);
        const cf = (order.customFields ?? {}) as any;
        // 条件写（P3）：与改派/取消并发时，旧骑手不得覆盖新骑手位置，也不得写已终态单
        const res: any = await this.connection.rawConnection.query(
            'UPDATE "order" SET "customFieldsRiderlat" = $1, "customFieldsRiderlng" = $2 '
            + 'WHERE id = $3 AND "customFieldsDeliverystaffid" = $4 '
            + 'AND "customFieldsDeliverystatus" = ANY($5::text[]) AND "state" <> \'Cancelled\' RETURNING id',
            [lat, lng, order.id, String(cf.deliveryStaffId ?? ''), ['assigned', 'in_progress']],
        );
        const rows = Array.isArray(res) && Array.isArray(res[0]) ? res[0] : res;
        if (!Array.isArray(rows) || !rows.length) {
            throw new UserInputError('订单已被取消或改派，无法上报位置');
        }
        // P8-4 轨迹留痕：实时位置（Order.customFields）送达即清空，历史点位落 campus_rider_location。
        // 同单 4s 内重复上报不落库（骑手端 5s/次，防重试/多端并发撑大表）；
        // 留痕失败绝不影响实时上报（C 端跟踪优先），仅告警供排查。
        try {
            await this.connection.rawConnection.query(
                'INSERT INTO campus_rider_location '
                + '("createdAt", "updatedAt", "channelId", "orderId", "riderCustomerId", lat, lng, "reportedAt") '
                + 'SELECT now(), now(), $1, $2, $3, $4, $5, now() '
                + 'WHERE NOT EXISTS (SELECT 1 FROM campus_rider_location '
                + `WHERE "orderId" = $2 AND "reportedAt" > now() - interval '4 seconds')`,
                [ctx.channelId, order.id, Number(cf.deliveryStaffId), lat, lng],
            );
        } catch (e: any) {
            Logger.warn(`骑手轨迹留痕失败 order=${order.id}: ${e?.message ?? e}`, 'RiderTask');
        }
        return order;
    }

    /** 用户催单（plan 2.4）：仅下单人本人；校园履约单未终态可催（含待接单/大厅阶段）；10min 内重复催单拒绝。
     * 一期催单不推送骑手（骑手端任务卡轮询读 customFields.urged 显示提醒），大厅阶段由调度墙「顾客催单」告警提示运营。 */
    async urgeOrder(ctx: RequestContext, orderId: ID) {
        if (!ctx.activeUserId) throw new ForbiddenError();
        const order = await this.connection
            .getRepository(ctx, Order)
            .findOne({ where: { id: orderId as any }, relations: ['customer'] });
        const cf = (order?.customFields ?? {}) as any;
        const hallStatus = String(cf.hallStatus ?? '');
        const activeHall = [
            'scheduled', 'pending_merchant', 'accepted', 'open', 'grabbed',
            'pending_dispatch', 'third_party', 'owned_pool', 'owned_dispatched', 'merchant_delivering',
        ].includes(hallStatus);
        if (!order || (!cf.deliveryStatus && !activeHall)) {
            throw new UserInputError('订单不存在或不在配送流程中');
        }
        // Customer 实体无 userId 标量属性（user 关系 eager），归属比对取 user.id
        if (order.customer?.user?.id !== ctx.activeUserId) {
            throw new ForbiddenError();
        }
        const status = cf.deliveryStatus as string;
        if (status === 'delivered' || status === 'exception' || hallStatus === 'delivered'
            || hallStatus === 'cancelled' || hallStatus === 'no_rider_final' || hallStatus === 'exception_final') {
            throw new UserInputError('当前状态无需催单');
        }
        const last = cf.urgedAt ? new Date(cf.urgedAt).getTime() : 0;
        if (Date.now() - last < 10 * 60 * 1000) {
            throw new UserInputError('已收到催单，请耐心等待');
        }
        await this.connection.getRepository(ctx, Order).update(order.id, {
            customFields: { urged: true, urgedAt: new Date() },
        } as any);
        return order;
    }

    /** 我的任务：本骑手名下已进入配送流程的订单，按多单路线序号（先取后送）排序，
     * 无序号时回退下单时间倒序。序号缺失且存在 ≥2 张在途单时惰性规划一次并回写。
     * customFields 为嵌入式物理列，QueryBuilder 用 embedded 路径 order.customFields.deliveryStaffId
     * （与 delivery-plugin 写法一致），裸列 order.deliveryStaffId 在 PG 不存在。
     * 渠道过滤：Order 无标量 channelId，join order.channels 过滤 channel.id（同 hall()）。 */
    async myTasks(ctx: RequestContext, status?: string) {
        const rider = await this.riderService.requireApprovedRider(ctx);
        const load = () => this.myTasksQuery(ctx, rider.id, status).getMany();

        const orders = await load();
        const active = orders.filter(o => ['assigned', 'in_progress'].includes(
            String((o.customFields as any)?.deliveryStatus ?? ''),
        ));
        const missingSeq = active.some(o => {
            const cf = (o.customFields ?? {}) as any;
            return cf.pickupSeq == null || cf.dropoffSeq == null;
        });
        if (active.length < 2 || !missingSeq || !this.routePlan) return orders;

        const rid = Number(rider.id);
        const last = this.routeSeqAt.get(rid) ?? 0;
        if (Date.now() - last < ROUTE_SEQ_REFRESH_MS) return orders;
        this.routeSeqAt.set(rid, Date.now());
        try {
            await this.routePlan.planForRider(ctx, { orderIds: active.map(o => o.id) });
        } catch {
            return orders; // 规划失败（缺点/服务异常）保持原顺序，下个窗口再试
        }
        return load();
    }

    /** 任务列表查询：取送序号升序（NULL 自然排在最后），同序按下单时间倒序 */
    private myTasksQuery(ctx: RequestContext, riderId: ID, status?: string) {
        const qb = this.connection
            .getRepository(ctx, Order)
            .createQueryBuilder('order')
            .leftJoin('order.channels', 'channel')
            // 任务卡展示商品摘要/件数：随任务一次性加载，避免逐单查询
            .leftJoinAndSelect('order.lines', 'line')
            .leftJoinAndSelect('line.productVariant', 'variant')
            .where('channel.id = :ch', { ch: ctx.channelId as any })
            .andWhere('order.customFields.deliveryStaffId = :id', { id: String(riderId) })
            .andWhere('order.customFields.deliveryStatus IS NOT NULL');
        if (status) {
            qb.andWhere('order.customFields.deliveryStatus = :s', { s: status });
        }
        return qb
            .orderBy('order.customFields.pickupSeq', 'ASC')
            .addOrderBy('order.customFields.dropoffSeq', 'ASC')
            .addOrderBy('order.createdAt', 'DESC');
    }

    /** 转单回大厅：assigned 未取货直接回；in_progress 已取货必须拍照交接存证。
     * 回大厅复用 backToHall（清骑手指派、hallStatus 复位 open），存证写 transferPhotos。
     * 一期转单不扣信用分（规则后续租户可配）。 */
    async transfer(ctx: RequestContext, orderId: ID, photos: string[], note?: string) {
        const order = await this.assertOwner(ctx, orderId);
        const status = (order.customFields as any).deliveryStatus;
        if (status === 'in_progress' && !photos?.length) {
            throw new UserInputError('已取货转单需拍照交接');
        }
        if (status !== 'assigned' && status !== 'in_progress') {
            throw new UserInputError('当前状态不允许转单');
        }
        // 条件回厅：订单若已被取消/退款脱厅（hallStatus 已终态），不得再改回 open 复活。
        // 位置残留/交接存证与回厅字段同语句写入（CAS 单次 UPDATE），避免两次写之间被取消/改派插入造成半更新。
        const back = await this.hall.backToHall(ctx, order.id as any, {
            // 转单即清除位置残留（plan 2.2 隐私：位置只跟随当前配送骑手）
            riderLat: null,
            riderLng: null,
            ...(photos?.length
                ? {
                    // transferPhotos 是 list 自定义字段，物理列为 simple-json（JSON 数组），
                    // transitionFrom 会对数组做 JSON.stringify；不能再手动 join 成逗号串，
                    // 否则列里存的是裸 URL，TypeORM 回读 JSON.parse 直接抛错，导致整个大厅/调度扫描不可用。
                    transferPhotos: photos,
                    transferNote: note ?? null,
                    transferAt: new Date(),
                }
                : {}),
        });
        if (!back) throw new UserInputError('订单已被取消或改派，无法转单');
        return order;
    }

    /** 骑手接自营任务：owned_pool → owned_dispatched 并绑定本人。
     * 与运营侧 acceptOwned 的差异：必须写 deliveryStaffId（否则骑手端 myTasks 读不到），且仅限当前渠道池内单。 */
    async acceptOwnedTask(ctx: RequestContext, orderId: ID) {
        const rider = await this.riderService.assertApprovedRider(ctx);
        const order = await this.connection
            .getRepository(ctx, Order)
            .findOne({ where: { id: orderId as any }, relations: ['channels'] });
        if (!order) throw new UserInputError('订单不存在');
        if (!(order.channels ?? []).some(c => Number(c.id) === Number(ctx.channelId))) {
            throw new ForbiddenError();
        }
        if (String((order.customFields as any)?.hallStatus ?? '') !== 'owned_pool') {
            throw new UserInputError('该自营任务已被接走或状态已变更');
        }
        const moved = await this.hall.transitionFrom(ctx, Number(orderId), ['owned_pool'], {
            deliveryPlan: 'owned',
            hallStatus: 'owned_dispatched',
            deliveryStatus: 'assigned',
            deliveryStaffId: String(rider.id),
            assignedAt: new Date(),
            pickedUpAt: null,
            campusCause: 'owned_accepted',
        });
        if (!moved) throw new UserInputError('该自营任务已被接走或状态已变更');
        return order;
    }

    /** 自营单送达：R1/R2 到校园交接点（入厅接力），R3 直送学生（复用 deliver：拍照 + 分成 + COD）。 */
    async ownedArrived(ctx: RequestContext, orderId: ID, photos?: string[], note?: string) {
        const order = await this.assertOwner(ctx, orderId, 'in_progress');
        const cf = (order.customFields ?? {}) as any;
        if (String(cf.hallStatus ?? '') !== 'owned_dispatched' || String(cf.deliveryPlan ?? '') !== 'owned') {
            throw new UserInputError('当前订单不在自营配送中');
        }
        if (String(cf.fulfillmentRoute ?? '') === 'R3') {
            return this.deliver(ctx, orderId, photos ?? [], note);
        }
        await this.thirdParty.completeFirstLeg(ctx, Number(orderId), 'owned_handover', photos);
        // 交接后订单已脱厅（deliveryStatus 清空）：重读返回，避免前端拿到旧状态
        return (await this.connection.getRepository(ctx, Order).findOne({ where: { id: orderId as any } })) ?? order;
    }

    /** 开始配送：assigned → in_progress。
     * 两段接力单（R1/R2 第一段已送达交接点并生成了 handoverCode）必须校验交接码，防丢餐扯皮。 */
    async start(ctx: RequestContext, orderId: ID, code?: string, photos?: string[]) {
        const order = await this.assertOwner(ctx, orderId, 'assigned');
        const cf = (order.customFields ?? {}) as any;
        const expected = String(cf.handoverCode ?? '');
        if (expected) {
            const orderKey = Number(order.id);
            if (isHandoverCodeExpired(cf.handoverCodeAt)) {
                throw new UserInputError('交接码已过期，请联系交接点重新核对');
            }
            if (await this.handoverLocked(orderKey)) {
                throw new UserInputError('交接码错误次数过多，请 10 分钟后再试');
            }
            if (String(code ?? '').trim() !== expected) {
                await this.recordHandoverFail(orderKey);
                throw new UserInputError('交接码不正确，请与交接点核对后重试');
            }
            await this.clearHandoverGuard(orderKey);
        }
        // 自营骑手确认取餐：owned_dispatched 无交接码，直接进入在途并写 pickedUpAt
        // （语义对齐运营侧 pickupOwned，复用同一状态机）
        if (String(cf.hallStatus ?? '') === 'owned_dispatched') {
            const owned: any = await this.connection.rawConnection.query(
                'UPDATE "order" SET "customFieldsDeliverystatus" = $1, "customFieldsPickedupat" = $2 '
                + 'WHERE id = $3 AND "customFieldsDeliverystatus" = $4 '
                + 'AND "customFieldsDeliverystaffid" = $5 AND "customFieldsHallstatus" = $6 '
                + `AND "state" <> 'Cancelled' RETURNING id`,
                ['in_progress', new Date(), order.id, 'assigned', String(cf.deliveryStaffId ?? ''), 'owned_dispatched'],
            );
            const ownedRows = Array.isArray(owned) && Array.isArray(owned[0]) ? owned[0] : owned;
            if (!Array.isArray(ownedRows) || !ownedRows.length) {
                throw new UserInputError('订单已被取消或改派，无法开始配送');
            }
            return order;
        }
        // P0-6 分段计时：货到交接点 → 本次取货的等待时长（秒），并在第一段未迟到时归因为交接等待
        const pickedAt = new Date();
        // P1-6 交接取证：滞留升级（≥2 档）/已报异常的争议单，取货必须拍照存证；普通单可选
        const disputed = !!cf.exceptionReportedAt || Number(cf.relayStaleLevel ?? 0) >= 2;
        if (disputed && !photos?.length) {
            throw new UserInputError('该订单处于争议/滞留状态，取货需拍照存证');
        }
        const handoverAtMs = cf.handoverAt ? new Date(cf.handoverAt).getTime() : NaN;
        const waitSec = Number.isFinite(handoverAtMs)
            ? Math.max(0, Math.round((pickedAt.getTime() - handoverAtMs) / 1000))
            : null;
        const lateReason = String(cf.leg1LateReason ?? '')
            || (waitSec != null && waitSec >= 10 * 60 ? 'handover_wait' : '');
        // 条件写（P2-3）：与用户取消/运营改派并发时，不得把已脱厅/已取消单改成 in_progress
        const res: any = await this.connection.rawConnection.query(
            'UPDATE "order" SET "customFieldsDeliverystatus" = $1, '
            + '"customFieldsHandoverwaitsec" = COALESCE("customFieldsHandoverwaitsec", $6), '
            + '"customFieldsLeg1latereason" = COALESCE("customFieldsLeg1latereason", $7), '
            + '"customFieldsPickupphotos" = COALESCE("customFieldsPickupphotos", $8), '
            + '"customFieldsPickupphotoat" = COALESCE("customFieldsPickupphotoat", $9), '
            + '"customFieldsPickedupat" = COALESCE("customFieldsPickedupat", $10) '
            + 'WHERE id = $2 AND "customFieldsDeliverystatus" = $3 '
            + 'AND "customFieldsDeliverystaffid" = $4 AND "customFieldsHallstatus" = $5 '
            + `AND "state" <> 'Cancelled' RETURNING id`,
            ['in_progress', order.id, 'assigned', String(cf.deliveryStaffId ?? ''), 'grabbed', waitSec, lateReason || null,
                photos?.length ? photos.join(',') : null, photos?.length ? pickedAt : null, pickedAt],
        );
        const rows = Array.isArray(res) && Array.isArray(res[0]) ? res[0] : res;
        if (!Array.isArray(rows) || !rows.length) {
            throw new UserInputError('订单已被取消或改派，无法开始配送');
        }
        return order;
    }

    /** R5 交接码重发后清空该单错误计数与锁定（新码生效，旧失败次数不应继续累计） */
    async resetHandoverGuard(orderId: ID): Promise<void> {
        await this.clearHandoverGuard(Number(orderId));
    }

    /**
     * 同交接点批量取货（P1-3）：一次提交多单，逐单校验交接码/状态，互不影响。
     * - 先统一校验归属（非本人直接 Forbidden），并限定同一交接点，避免把不同点位的货混在一起取；
     * - 再逐单走 start()（各自的交接码校验/失败计数/条件写都复用单条逻辑）；
     * - 返回逐单结果，前端按结果提示成功数与失败原因，不因个别失败回滚已成功单。
     */
    async batchStart(ctx: RequestContext, inputs: Array<{ orderId: ID; code?: string }>) {
        const list = (inputs ?? []).filter(i => i?.orderId != null);
        if (!list.length) throw new UserInputError('请选择要取货的订单');
        if (list.length > 10) throw new UserInputError('单次最多批量取货 10 单');
        const points = new Set<string>();
        for (const item of list) {
            // 归属校验（不校验状态）：状态错误留给逐单 start 返回，避免一单不合法整批失败
            const order = await this.assertOwner(ctx, item.orderId);
            points.add(String((order.customFields as any)?.handoverPointName ?? '').trim());
        }
        if (points.size > 1) throw new UserInputError('批量取货仅支持同一交接点的订单');
        const results: Array<{ orderId: string; ok: boolean; message: string }> = [];
        for (const item of list) {
            try {
                await this.start(ctx, item.orderId, item.code);
                results.push({ orderId: String(item.orderId), ok: true, message: '' });
            } catch (e: any) {
                results.push({ orderId: String(item.orderId), ok: false, message: e?.message || '取货失败' });
            }
        }
        return results;
    }

    /** 是否处于交接码锁止期（跨实例：dedupe 优先，未注入退回进程内 Map） */
    private async handoverLocked(orderKey: number): Promise<boolean> {
        if (this.dedupe) return this.dedupe.seen(`handover_lock:${orderKey}`, HANDOVER_LOCK_MS);
        const until = this.handoverLockUntil.get(orderKey);
        return until != null && until > Date.now();
    }

    /** 记一次交接码错误；达到阈值转为 10 分钟锁止 */
    private async recordHandoverFail(orderKey: number): Promise<void> {
        if (this.dedupe) {
            const fails = await this.dedupe.incr(`handover_fail:${orderKey}`, HANDOVER_LOCK_MS);
            if (fails >= HANDOVER_MAX_FAILS) {
                await this.dedupe.mark(`handover_lock:${orderKey}`, HANDOVER_LOCK_MS);
                await this.dedupe.del(`handover_fail:${orderKey}`);
            }
            return;
        }
        const fails = (this.handoverFails.get(orderKey) ?? 0) + 1;
        if (fails >= HANDOVER_MAX_FAILS) {
            this.handoverFails.delete(orderKey);
            this.handoverLockUntil.set(orderKey, Date.now() + HANDOVER_LOCK_MS);
        } else {
            this.handoverFails.set(orderKey, fails);
        }
    }

    private async clearHandoverGuard(orderKey: number): Promise<void> {
        this.handoverFails.delete(orderKey);
        this.handoverLockUntil.delete(orderKey);
        if (this.dedupe) {
            await this.dedupe.del(`handover_fail:${orderKey}`);
            await this.dedupe.del(`handover_lock:${orderKey}`);
        }
    }

    /** 交接码读取（R1/R2 第二段起送必填）：仅本单骑手、assigned/in_progress 可读。
     *  原实现交接码只写入不暴露，骑手只能线下向交接点口头索取，取不到就卡在 grabbed 直到超时回厅。 */
    async handoverCode(ctx: RequestContext, orderId: ID): Promise<string | null> {
        const order = await this.assertOwner(ctx, orderId);
        const cf = (order.customFields ?? {}) as any;
        if (cf.deliveryStatus !== 'assigned' && cf.deliveryStatus !== 'in_progress') return null;
        return cf.handoverCode ? String(cf.handoverCode) : null;
    }

    /**
     * A3：骑手在「已派单、未取餐」时主动重发交接码。
     * - 复用 A2 同一生成器与 TTL（新码 10 分钟内有效）；
     * - 单条 CAS 覆盖 handoverCode/handoverCodeAt：旧码即刻失效，不存在新旧码同时可用；
     * - 限频：同单 3 分钟内只能重发一次（dedupe 跨实例计数，未注入退回进程内 Map），防无限刷新；
     * - 成功后清空交接码错误计数/锁止，避免旧码连错 5 次的锁止影响新码。
     * 仅本单骑手（assertOwner 校验归属与 assigned 状态）。
     */
    async resendHandoverCode(ctx: RequestContext, orderId: ID): Promise<string> {
        const order = await this.assertOwner(ctx, orderId, 'assigned');
        const cf = (order.customFields ?? {}) as any;
        if (!cf.handoverCode) throw new UserInputError('该订单无需交接码（非两段接力单）');
        const orderKey = Number(order.id);
        await this.claimRiderResendWindow(orderKey);
        const code = generateHandoverCode();
        const res: any = await this.connection.rawConnection.query(
            'UPDATE "order" SET "customFieldsHandovercode" = $1, "customFieldsHandovercodeat" = $2 '
            + 'WHERE id = $3 AND "customFieldsDeliverystatus" = $4 '
            + 'AND "customFieldsDeliverystaffid" = $5 AND "customFieldsHallstatus" = $6 '
            + `AND "state" <> 'Cancelled' RETURNING id`,
            [code, new Date(), orderKey, 'assigned', String(cf.deliveryStaffId ?? ''), 'grabbed'],
        );
        const rows = Array.isArray(res) && Array.isArray(res[0]) ? res[0] : res;
        if (!Array.isArray(rows) || !rows.length) {
            // 状态已变（已取餐/取消/改派）：不占用限频窗口
            await this.releaseRiderResendWindow(orderKey);
            throw new UserInputError('订单已开始配送、已取消或已改派，无法重发交接码');
        }
        await this.clearHandoverGuard(orderKey);
        Logger.log(`骑手重发交接码 order=${orderKey} rider=${cf.deliveryStaffId}（明文不落日志）`, 'RiderTask');
        return code;
    }

    /** 同单 3 分钟限频：dedupe 走原子计数（跨实例），未注入退回进程内 Map */
    private async claimRiderResendWindow(orderKey: number): Promise<void> {
        if (this.dedupe) {
            const n = await this.dedupe.incr(
                `handover_rider_resend:${orderKey}`,
                RiderTaskService.HANDOVER_RIDER_RESEND_MS,
            );
            if (n > 1) throw new UserInputError('交接码重发过于频繁，请 3 分钟后再试');
            return;
        }
        const last = this.riderResendAt.get(orderKey);
        if (last != null && Date.now() - last < RiderTaskService.HANDOVER_RIDER_RESEND_MS) {
            throw new UserInputError('交接码重发过于频繁，请 3 分钟后再试');
        }
        this.riderResendAt.set(orderKey, Date.now());
    }

    private async releaseRiderResendWindow(orderKey: number): Promise<void> {
        this.riderResendAt.delete(orderKey);
        if (this.dedupe) await this.dedupe.del(`handover_rider_resend:${orderKey}`);
    }

    /** 送达：拍照必传 → delivered → 分成入余额（0 分成单跳过入账）；COD 单需填实收金额并落收款台账 */
    /** 送达后补 Vendure 履约单：按订单行创建 manual Fulfillment 并流转 Shipped → Delivered，
     * 让后台订单状态与履约状态一致。幂等：已有履约单（非 Cancelled）或订单已 Delivered 则跳过；
     * 失败由调用方记日志/告警，不影响已落库的送达终态。 */
    private async syncVendureFulfillment(ctx: RequestContext, orderInput: Order) {
        if (!this.orderService) return;
        // 只加载 lines：同时加载 lines + fulfillments 两个集合会让 TypeORM 在
        // RelationIdLoader 里 Promise.all 并行发多条关系查询，导致同一 pg client 并发 query
        // （pg 8 弃用告警，pg 9 直接报错）。
        const order = await this.connection.getRepository(ctx, Order).findOne({
            where: { id: orderInput.id as any },
            relations: { lines: true },
        });
        if (!order || order.state === 'Cancelled' || order.state === 'Delivered') return;
        const ffRows: any = await this.connection.rawConnection.query(
            'SELECT count(*)::int AS c FROM order_fulfillments_fulfillment j ' +
                'JOIN fulfillment f ON f.id = j."fulfillmentId" ' +
                'WHERE j."orderId" = $1 AND f.state <> \'Cancelled\'',
            [order.id],
        );
        const ffList = Array.isArray(ffRows) && Array.isArray(ffRows[0]) ? ffRows[0] : (ffRows?.rows ?? ffRows);
        if (Number(ffList?.[0]?.c ?? 0) > 0) return;
        const lines = (order.lines ?? [])
            .filter((l: any) => l.quantity > 0)
            .map((l: any) => ({ orderLineId: l.id, quantity: l.quantity }));
        if (!lines.length) return;
        const fulfillment: any = await this.orderService.createFulfillment(ctx, {
            handler: {
                code: 'manual-fulfillment',
                arguments: [
                    { name: 'method', value: '' },
                    { name: 'trackingCode', value: '' },
                ],
            },
            lines,
        });
        if (!fulfillment || fulfillment.errorCode) {
            throw new Error(fulfillment?.message ?? '创建履约单失败');
        }
        for (const state of ['Shipped', 'Delivered']) {
            const res: any = await this.orderService.transitionFulfillmentToState(ctx, fulfillment.id, state as any);
            if (!res || res.errorCode) {
                throw new Error(res?.message ?? `履约单流转 ${state} 失败`);
            }
        }
    }

    async deliver(ctx: RequestContext, orderId: ID, photos: string[], note?: string, cashAmount?: number) {
        if (!photos?.length) throw new UserInputError('送达需至少一张照片');
        const order = await this.assertOwner(ctx, orderId, 'in_progress');
        const rider = await this.riderService.requireApprovedRider(ctx);
        const hallStatus = String((order.customFields as any)?.hallStatus ?? '');
        // 自营单仅 R3（直送学生）可由骑手直接送达；R1/R2 自营单必须先「送达交接点」进接力大厅
        if (hallStatus === 'owned_dispatched'
            && String((order.customFields as any)?.fulfillmentRoute ?? '') !== 'R3') {
            throw new UserInputError('自营接力单请使用「送达交接点」');
        }
        const allowedHall = hallStatus === 'owned_dispatched' ? ['owned_dispatched'] : ['grabbed'];
        // COD 单：送达前必须先确认实收金额（金额必填），否则不落 delivered（防「已送达但无收款」）
        const cashRequired = this.codCollection ? await this.codCollection.requiresCash(ctx, order.id) : false;
        const collected = cashAmount == null ? null : Math.round(Number(cashAmount));
        if (cashRequired && (!collected || collected <= 0)) {
            throw new UserInputError('货到付款单送达需填写实收金额（单位：分）');
        }
        // 小费以实际收取的 surcharge 为准：customFields.tip 可能因写入失败未真正计费，
        // 按 cf.tip 计分成会虚高（平台多发钱）。
        const tip = this.actualTip(order);
        const cfg = await this.getConfig(ctx, order);
        const baseEarning = this.calcEarning(order, cfg, tip);
        const deliveredAt = new Date();
        // P3-1 动态激励：高峰时段奖 + 预约兑现奖 + 当日冲单奖（失败按 0 处理，绝不阻断送达）
        const incentive = await this.resolveIncentive(ctx, order, cfg, rider.id as number, deliveredAt);
        const earning = baseEarning + incentive.bonus;
        // P2-2 分段责任：送达时补齐迟到归因（取货时已判定的 leg1_late/handover_wait 优先保留）
        const lateReason = lateAttribution((order.customFields ?? {}) as any, deliveredAt);
        // 单条原子 UPDATE 完成「认领 + 终态」：deliveryStatus 条件更新与 hallStatus/照片/分成/位置清空
        // 同语句落库（原两步写在两步之间宕机会留下 delivered 但 hallStatus 仍旧态的半完成单）。
        // RETURNING id 取 affected 行数，防并发双送达 → 双分成入账（对齐 grab() 的锁语义）。
        const claimed: any = await this.connection.rawConnection.query(
            'UPDATE "order" SET "customFieldsDeliverystatus" = $1, "customFieldsDeliveredat" = $2, '
            + '"customFieldsHallstatus" = $3, "customFieldsDeliveryphotos" = $4, "customFieldsDeliverynote" = $5, '
            + '"customFieldsRiderearning" = $6, "customFieldsRiderlat" = NULL, "customFieldsRiderlng" = NULL, '
            + '"customFieldsLeg1latereason" = COALESCE("customFieldsLeg1latereason", $11) '
            // 已取消单绝不落 delivered（否则取消退款后仍会算作送达并入账分成）；
            // 同时锚定「当前仍是本人的 grabbed 单」，防改派窗口内旧骑手完成送达并领分成。
            // 自营 R3 单锚定 owned_dispatched（接力单已在上面拒绝，不会误走此分支）。
            + `WHERE id = $7 AND "customFieldsDeliverystatus" = $8 AND "customFieldsDeliverystaffid" = $9 `
            + `AND "customFieldsHallstatus" = ANY($10::text[]) AND "state" <> 'Cancelled' RETURNING id`,
            ['delivered', deliveredAt, 'delivered', JSON.stringify(photos), note ?? null, earning, order.id, 'in_progress',
                String((order.customFields as any).deliveryStaffId ?? ''), allowedHall, lateReason || null],
        );
        const claimedRows = Array.isArray(claimed) ? claimed[0] : claimed;
        if (!claimedRows?.length) throw new UserInputError('订单已被取消或处理，无法送达');
        // COD 收款台账：已送达即现金已收，登记 confirmed 收款并结算支付；失败不回滚送达（留痕待补录）
        if (cashRequired && collected && this.codCollection) {
            try {
                await this.codCollection.register(ctx, order.id, {
                    amount: collected,
                    source: 'delivery_confirm',
                    collectedByRole: 'rider',
                    collectedById: rider.id as number,
                    collectedByName:
                        [rider.firstName, rider.lastName].filter(Boolean).join(' ').trim() || null,
                    handoverCode: (order.customFields as any)?.handoverCode ?? null,
                    note: '骑手送达确认实收',
                });
            } catch (e: any) {
                Logger.error(
                    `COD 收款登记失败（订单 ${order.code ?? order.id}，实收 ${collected} 分，需人工补录）：${e?.message ?? e}`,
                    'RiderTask',
                );
                void this.feishu?.pushEvent(
                    'alert',
                    'COD 收款记录落库失败',
                    `订单 ${order.code ?? order.id} 已送达，但实收 ${collected} 分未落收款台账，请人工补录。原因：${e?.message ?? e}`,
                    order.code,
                    `cod_receipt_failed:${order.code ?? order.id}`,
                );
            }
        }
        // 送达即补 Vendure 履约单并流转 Shipped → Delivered，使后台订单状态与履约状态一致。
        // 失败不回滚送达（订单已是终态），记日志/告警供人工补发。
        try {
            await this.syncVendureFulfillment(ctx, order);
        } catch (e: any) {
            Logger.error(`订单 ${order.code ?? order.id} 履约单同步失败：${e?.message ?? e}`, 'RiderTask');
            void this.feishu?.pushEvent(
                'alert',
                '履约单同步失败',
                `订单 ${order.code ?? order.id} 已送达，但 Vendure 履约单未生成：${e?.message ?? e}`,
                order.code,
                `fulfill_sync_failed:${order.code ?? order.id}`,
            );
        }
        if (earning === 0) {
            // 0 分成单：不写 earning 不调 addBalance（余额端口对 0 金额入账会抛错，
            // 且 0 金额 pending 行会在钱包补账时永久重试报错）。
            // 判据只看 earning（小费已计入 calcEarning），避免 earning=0 但 tip>0 时仍落 0 元 pending。
            Logger.log(`订单 ${order.code ?? order.id} 0 分成，跳过入账`, 'RiderTask');
        } else {
            // 先落 earning（pending），入账成功才置 credited：addBalance 失败时订单已终态、
            // 骑手重试会被状态机挡住，留 pending 供 myRiderWallet 读取时补账（避免「有分成记录但钱未到」）。
            // 外层兜底：earning 行落库失败时订单已送达（客户端重试会被状态机挡住），只记错误日志供人工补账。
            try {
                const earningRow = await this.connection.getRepository(ctx, RiderEarning).save({
                    orderId: order.id,
                    riderCustomerId: rider.id,
                    amount: earning,
                    tip,
                    bonus: incentive.bonus,
                    bonusNote: incentive.note || null,
                    status: 'pending',
                    channelId: ctx.channelId,
                } as any);
                // 行级认领后再入账（P1）：防「入账成功但置 credited 失败 → 钱包补账再次入账」与并发补账双加；
                // 认领失败说明另一路已在处理，直接跳过。
                const claimed: any = await this.connection.rawConnection.query(
                    'UPDATE rider_earning SET status = $1 WHERE id = $2 AND status = $3 RETURNING id',
                    ['crediting', earningRow.id, 'pending'],
                );
                const claimedRows = Array.isArray(claimed) && Array.isArray(claimed[0]) ? claimed[0] : claimed;
                if (!Array.isArray(claimedRows) || !claimedRows.length) {
                    Logger.warn(`分成 ${earningRow.id} 已被另一路认领，跳过本次入账`, 'RiderTask');
                } else {
                    const port = getCouponBalancePort();
                    if (port) {
                        try {
                            await port.addBalance(ctx, rider.id as number, earning);
                            await this.connection.getRepository(ctx, RiderEarning).update(earningRow.id, {
                                status: 'credited',
                            } as any);
                        } catch (e: any) {
                            // 回 pending 供钱包补账重试（crediting 需等待超时才可重试）
                            await this.connection.getRepository(ctx, RiderEarning)
                                .update(earningRow.id, { status: 'pending' } as any)
                                .catch(() => undefined);
                            Logger.error(`分成入账失败（earning ${earningRow.id} 留 pending 待补账）：${e?.message ?? e}`, 'RiderTask');
                        }
                    } else {
                        Logger.warn('余额端口未注册，分成未入账', 'RiderTask');
                        await this.connection.getRepository(ctx, RiderEarning)
                            .update(earningRow.id, { status: 'pending' } as any)
                            .catch(() => undefined);
                    }
                }
            } catch (e: any) {
                Logger.error(
                    `分成落库失败（订单已送达 ${order.code ?? order.id}，需人工补账 ${earning} 分）：${e?.message ?? e}`,
                    'RiderTask',
                );
                // 订单已送达不可重试，分成只能人工补：仅日志会静默丢钱，必须推运营群
                void this.feishu?.pushEvent(
                    'alert',
                    '骑手分成落库失败',
                    `订单 ${order.code ?? order.id} 已送达，但分成 ${earning} 分未落库，请人工补账。原因：${e?.message ?? e}`,
                    order.code,
                    `earning_persist_failed:${order.code ?? order.id}`,
                );
            }
        }
        // 完单信用加分（+2）；非资金项，失败不阻断送达
        try {
            await this.credit.adjust(ctx, rider.id as any, CREDIT_COMPLETE, 'complete', order.id as any);
        } catch (e: any) {
            Logger.warn(`完单信用加分失败：${e?.message ?? e}`, 'RiderTask');
        }
        // 通知下单用户已送达（fire-and-forget）
        this.notify.user(ctx, order.id as any, 'orderDelivered');
        return order;
    }

    /** 异常上报：仅配送中（已接单/配送中）可上报，记录上报时间供调度扫描超时升级 */
    async reportException(ctx: RequestContext, orderId: ID, type: string, photos: string[], note?: string) {
        if (!EXCEPTION_TYPES.includes(String(type ?? ''))) {
            throw new UserInputError('异常类型不合法');
        }
        const order = await this.assertOwner(ctx, orderId);
        const status = (order.customFields as any)?.deliveryStatus;
        if (status !== 'assigned' && status !== 'in_progress') {
            throw new UserInputError('当前状态不允许上报异常');
        }
        // 条件写：并发取消/改派时不得把非本人/已终态单改成 exception（原先读后写存在竞态）
        const res: any = await this.connection.rawConnection.query(
            'UPDATE "order" SET "customFieldsDeliverystatus" = $1, "customFieldsExceptiontype" = $2, '
            + '"customFieldsExceptionphotos" = $3, "customFieldsExceptionnote" = $4, '
            + '"customFieldsExceptionreportedat" = $5 '
            + 'WHERE id = $6 AND "customFieldsDeliverystatus" = ANY($7::text[]) '
            + 'AND "customFieldsDeliverystaffid" = $8 AND "state" <> \'Cancelled\' RETURNING id',
            ['exception', type, JSON.stringify(photos ?? []), note ?? null, new Date(), order.id,
                ['assigned', 'in_progress'], String((order.customFields as any)?.deliveryStaffId ?? '')],
        );
        const rows = Array.isArray(res) && Array.isArray(res[0]) ? res[0] : res;
        if (!Array.isArray(rows) || !rows.length) {
            throw new UserInputError('订单已被取消或改派，无法上报异常');
        }
        return order;
    }

    /** P3-1 本单激励：按订单渠道配置 + 骑手当日（东八区）已完成单数计算。
     * 统计失败/配置脏 → 0 奖励并告警，不影响送达与基础分成。 */
    private async resolveIncentive(
        ctx: RequestContext,
        order: Order,
        cfg: CampusFulfillmentConfig,
        riderId: number,
        deliveredAt: Date,
    ): Promise<{ bonus: number; note: string }> {
        const config = parseRiderIncentive((cfg as any).riderIncentive);
        if (!config?.enabled) return { bonus: 0, note: '' };
        try {
            const { start, end } = chinaDayRange(deliveredAt);
            const res: any = await this.connection.rawConnection.query(
                'SELECT count(*)::int AS c FROM "order" WHERE "customFieldsDeliverystaffid" = $1 '
                + 'AND "customFieldsDeliverystatus" = \'delivered\' '
                + 'AND "customFieldsDeliveredat" >= $2 AND "customFieldsDeliveredat" < $3 '
                + 'AND "state" <> \'Cancelled\'',
                [String(riderId), start, end],
            );
            const rows = Array.isArray(res) && Array.isArray(res[0]) ? res[0] : res;
            const completedToday = Number(rows?.[0]?.c ?? 0) || 0;
            // 预约兑现：第二段接力单由预约骑手本人送达（relayReservedRiderId 为预约时写入的骑手）
            const isReservationFulfilled =
                String(((order.customFields ?? {}) as any).relayReservedRiderId ?? '') === String(riderId);
            return computeRiderIncentive({ config, deliveredAt, completedToday, isReservationFulfilled });
        } catch (e: any) {
            Logger.warn(`骑手激励计算失败（订单 ${order.code ?? order.id}，按 0 处理）：${e?.message ?? e}`, 'RiderTask');
            return { bonus: 0, note: '' };
        }
    }

    /** 实收跑腿小费：以订单小费 surcharge 合计为准（0 元小费在 errand.service 只清不加） */
    private actualTip(order: Order): number {
        const list = ((order as any).surcharges ?? []) as Array<{ description?: string; listPrice?: number }>;
        return list
            .filter(s => s?.description === ERRAND_TIP_SURCHARGE_DESC)
            .reduce((sum, s) => sum + Number(s?.listPrice ?? 0), 0);
    }

    private calcEarning(order: Order, cfg: CampusFulfillmentConfig, tip: number): number {
        // 跑腿单：跑腿费在 orderLines 单价中（虚拟商品 0 元时全在 shipping）；统一取 shipping + 实收小费
        const shipping = order.shipping || 0;
        return Math.floor(((shipping + tip) * cfg.riderCommissionRate) / 100);
    }

    /** 配送配置按订单所属渠道解析（P2）：跨店骑手请求头渠道与订单渠道不一致时，佣金比例必须锚定订单渠道 */
    private async getConfig(ctx: RequestContext, order?: Order) {
        const orderChannelId = Number(((order as any)?.channels ?? [])[0]?.id ?? NaN);
        const channelId = Number.isFinite(orderChannelId) && orderChannelId > 0 ? orderChannelId : ctx.channelId;
        const cfg = await this.connection
            .getRepository(ctx, CampusFulfillmentConfig)
            .findOne({ where: { channelId: channelId as any } });
        if (!cfg) throw new UserInputError('校园履约未配置');
        return cfg;
    }

    private async assertOwner(ctx: RequestContext, orderId: ID, expect?: string) {
        // 在途履约（取货/送达/转单/联系顾客/上报异常）只看审核态：信用分不足仍必须能送达已接订单
        const rider = await this.riderService.requireApprovedRider(ctx);
        const order = await this.connection
            .getRepository(ctx, Order)
            .findOne({ where: { id: orderId as any }, relations: ['customer', 'channels', 'surcharges'] });
        const cf = order?.customFields as any;
        if (!order || cf?.deliveryStaffId !== String(rider.id)) throw new ForbiddenError();
        if (expect && cf?.deliveryStatus !== expect) {
            throw new UserInputError(`当前状态不允许该操作（期望 ${expect}）`);
        }
        return order;
    }
}
