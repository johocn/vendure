import { Request, Response } from 'express';
import { ChannelService, SessionService } from '@vendure/core';
import { OrderFulfillmentService } from './order-fulfillment.service';
/**
 * 订单履约 SSE 实时通道（P0）。
 *
 * - 路由挂在根路径 `/fulfillment/stream?orderId=...`（与 FeishuController 一致，无 /shop-api 前缀）。
 * - 认证复用 shop session token：`Authorization: Bearer <sessionToken>` + `vendure-token`。
 * - 进程内每 3s 计算一次状态投影，内容变化才推送 snapshot；15s 心跳；终态推 done 并关闭。
 * - Nginx 需对本路径关闭 proxy_buffering（响应头已加 X-Accel-Buffering: no 兜底）。
 */
export declare class OrderFulfillmentController {
    private sessionService;
    private channelService;
    private fulfillment;
    constructor(sessionService: SessionService, channelService: ChannelService, fulfillment: OrderFulfillmentService);
    stream(req: Request, res: Response): Promise<void>;
}
