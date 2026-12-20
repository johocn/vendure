import { ID, RequestContext } from '@vendure/core';
import { R2MarkService } from './r2-mark.service';
import { HallGrabService } from './hall-grab.service';
import { HallService } from './hall.service';
import { RiderTaskService } from './rider-task.service';
import { OrderFulfillmentService } from './order-fulfillment.service';
import { RelayReservationService } from './relay-reservation.service';
import { RiderService } from './rider.service';
export declare class RiderTaskShopResolver {
    private riderTaskService;
    private r2Mark;
    private hall;
    private hallGrab;
    private relay;
    private fulfillment;
    private riderService;
    constructor(riderTaskService: RiderTaskService, r2Mark: R2MarkService, hall: HallService, hallGrab: HallGrabService, relay: RelayReservationService, fulfillment: OrderFulfillmentService, riderService: RiderService);
    /** 统一履约状态投影（P0）：状态机 + 时间线 + ETA + 骑手 + 行动标记，仅下单人本人可查 */
    orderFulfillment(ctx: RequestContext, orderId: ID): Promise<import("./order-fulfillment.service").OrderFulfillmentSnapshot>;
    /** 接力预约看板（P0）：第一段 ETA 进入 15 分钟窗口的 R1/R2 单 + 本人已预约单 */
    campusRelayBoard(ctx: RequestContext): Promise<any[]>;
    /** 自营任务池（骑手端自营入口）：跨营业渠道 owned_pool 单。
     * 只读入口：审核通过即可查看；接自营单（acceptOwned）才校验可接新单资格。 */
    campusOwnedPoolAll(ctx: RequestContext): Promise<{
        id: ID;
        code: string;
        total: number;
        shipping: number;
        createdAt: Date;
        channelId: string;
        channelName: string;
        itemSummary: string | null;
        itemCount: number;
        customFields: any;
    }[]>;
    /** 需登录骑手：service 内部 requireApprovedRider（审核通过即可读任务），信用分不足不影响在途任务。 */
    campusMyTasks(ctx: RequestContext, status?: string): Promise<import("@vendure/core").Order[]>;
    /** 骑手侧顾客联系方式（号码保护）：仅本单骑手可查，返回 display/callable 而非真实号 */
    campusRiderCustomerContact(ctx: RequestContext, orderId: ID): Promise<import("./privacy-number.service").PrivacyContact>;
    /** 送达前 COD 应收金额（分）：仅本单骑手可查，非 COD 单 required=false */
    campusRiderCodInfo(ctx: RequestContext, orderId: ID): Promise<{
        required: boolean;
        amount: number;
    }>;
    /** 需登录：仅下单人本人可查（service 内归属校验） */
    campusOrderRider(ctx: RequestContext, orderId: ID): Promise<{
        realName: any;
        credit: any;
        phone: null;
        location: {
            lat: number;
            lng: number;
        } | null;
        destination: {
            name: string;
            detail: string | null;
            lat: number;
            lng: number;
        } | null;
        distanceMeters: number | null;
        etaMinutes: number | null;
        deliveryStatus: any;
        relayStage: string | null;
    } | null>;
    /** 交接码：仅本单骑手可查（R1/R2 第二段起送必填），未指派/已送达返回 null */
    campusTaskHandoverCode(ctx: RequestContext, orderId: ID): Promise<string | null>;
    /** 开始配送：接力单（R1/R2）需传交接码；争议/滞留单需传取货照片（P1-6）。 */
    campusStartTask(ctx: RequestContext, orderId: ID, code?: string, photos?: string[]): Promise<import("@vendure/core").Order>;
    /** 同交接点批量取货（P1-3）：逐单校验交接码，返回逐单结果（单条失败不影响其余） */
    campusBatchStartTasks(ctx: RequestContext, orders: Array<{
        orderId: ID;
        code?: string;
    }>): Promise<{
        orderId: string;
        ok: boolean;
        message: string;
    }[]>;
    /** 转单回大厅；已取货必须拍照交接。错误语义：未登录/非本人 ForbiddenError，状态/缺照片 UserInputError。 */
    campusTransferTask(ctx: RequestContext, orderId: ID, photos: string[], note?: string): Promise<import("@vendure/core").Order>;
    /** 骑手接自营任务：owned_pool → owned_dispatched 并绑定本人（含渠道归属校验）。 */
    campusRiderAcceptOwned(ctx: RequestContext, orderId: ID): Promise<import("@vendure/core").Order>;
    /** 自营单送达：R1/R2 到校园交接点入厅接力；R3 直送学生（拍照 + 分成）。 */
    campusRiderOwnedArrived(ctx: RequestContext, orderId: ID, photos?: string[], note?: string): Promise<import("@vendure/core").Order>;
    campusDeliverTask(ctx: RequestContext, orderId: ID, photos: string[], note?: string, cashAmount?: number): Promise<import("@vendure/core").Order>;
    /** 预约接力（P0）：订单保持前段状态、对该骑手独占；货到交接点后自动转为指派 */
    campusReserveRelay(ctx: RequestContext, orderId: ID): Promise<{
        ok: boolean;
        expireAt: Date;
    }>;
    /** 释放本人接力预约（货到前有效；货已到需直接取货或转单） */
    campusReleaseRelay(ctx: RequestContext, orderId: ID): Promise<boolean>;
    /** 骑手位置上报（配送中 10s 一次）：本人 + assigned/in_progress 才写，送达/转单由 service 清除。 */
    campusRiderReportLocation(ctx: RequestContext, orderId: ID, lat: number, lng: number): Promise<import("@vendure/core").Order>;
    campusReportException(ctx: RequestContext, orderId: ID, type: string, photos: string[], note?: string): Promise<import("@vendure/core").Order>;
    /** R2 快递单到校确认：本人 + fulfillmentRoute='R2'，service 内校验，违规抛 Forbidden/UserInputError。 */
    campusMarkArrived(ctx: RequestContext, orderId: ID): Promise<{
        leg1Status: string;
    }>;
    /** R5 顾客侧重发交接码：订单归属校验在 service，仅待交接订单可重发（同单 10 分钟限流）。 */
    campusResendHandoverCode(ctx: RequestContext, orderId: ID): Promise<string>;
    /** A3 骑手侧重发交接码：仅本单骑手、已派单未取餐可重发（同单 3 分钟限频）。 */
    campusRiderResendHandoverCode(ctx: RequestContext, orderId: ID): Promise<string>;
    /** 用户催单（plan 2.4）：状态/频率校验在 service，标记 urged=true + urgedAt。 */
    campusUrgeOrder(ctx: RequestContext, orderId: ID): Promise<import("@vendure/core").Order>;
}
