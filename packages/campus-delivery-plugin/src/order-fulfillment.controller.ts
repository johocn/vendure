import { Controller, Get, Req, Res } from '@nestjs/common';
import { Request, Response } from 'express';
import {
    ChannelService,
    ForbiddenError,
    RequestContext,
    SessionService,
    UserInputError,
} from '@vendure/core';
import { OrderFulfillmentService } from './order-fulfillment.service';

/** 取 Authorization: Bearer <sessionToken> */
function readBearer(req: Request): string {
    const auth = String(req.headers['authorization'] ?? '');
    return auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
}

/** 请求头可能为 string | string[]，统一取首个 */
function firstHeader(value: string | string[] | undefined): string {
    if (Array.isArray(value)) return String(value[0] ?? '');
    return String(value ?? '');
}

/**
 * 订单履约 SSE 实时通道（P0）。
 *
 * - 路由挂在根路径 `/fulfillment/stream?orderId=...`（与 FeishuController 一致，无 /shop-api 前缀）。
 * - 认证复用 shop session token：`Authorization: Bearer <sessionToken>` + `vendure-token`。
 * - 进程内每 3s 计算一次状态投影，内容变化才推送 snapshot；15s 心跳；终态推 done 并关闭。
 * - Nginx 需对本路径关闭 proxy_buffering（响应头已加 X-Accel-Buffering: no 兜底）。
 */
@Controller('fulfillment')
export class OrderFulfillmentController {
    constructor(
        private sessionService: SessionService,
        private channelService: ChannelService,
        private fulfillment: OrderFulfillmentService,
    ) {}

    @Get('stream')
    async stream(@Req() req: Request, @Res() res: Response): Promise<void> {
        const orderId = String(req.query.orderId ?? '');
        if (!orderId) {
            res.status(400).json({ message: 'ORDER_REQUIRED' });
            return;
        }
        const token = readBearer(req);
        if (!token) {
            res.status(401).json({ message: 'UNAUTHORIZED' });
            return;
        }
        const channelToken = firstHeader(req.headers['vendure-token']);
        let channel;
        try {
            channel = channelToken
                ? await this.channelService.getChannelFromToken(channelToken)
                : await this.channelService.getDefaultChannel();
        } catch {
            res.status(401).json({ message: 'CHANNEL_NOT_FOUND' });
            return;
        }
        const session = await this.sessionService.getSessionFromToken(token);
        if (!session?.user) {
            res.status(401).json({ message: 'UNAUTHORIZED' });
            return;
        }

        const ctx = new RequestContext({
            apiType: 'shop',
            channel,
            session,
            isAuthorized: true,
            authorizedAsOwnerOnly: false,
        });

        // 首帧兼做归属校验：未登录/非本人直接返回 JSON 错误，不进入 SSE
        let first: Awaited<ReturnType<OrderFulfillmentService['snapshot']>>;
        try {
            first = await this.fulfillment.snapshot(ctx, orderId);
        } catch (e) {
            if (e instanceof ForbiddenError) {
                res.status(403).json({ message: 'FORBIDDEN' });
            } else if (e instanceof UserInputError) {
                res.status(404).json({ message: 'ORDER_NOT_FOUND' });
            } else {
                res.status(500).json({ message: 'SNAPSHOT_FAILED' });
            }
            return;
        }

        res.status(200);
        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.setHeader('Connection', 'keep-alive');
        // 反向代理不缓冲，保证事件即时到达
        res.setHeader('X-Accel-Buffering', 'no');
        res.flushHeaders?.();

        let closed = false;
        let busy = false;
        let heartbeat = 0;
        let lastPayload = '';
        let timer: ReturnType<typeof setInterval> | null = null;

        const cleanup = () => {
            if (closed) return;
            closed = true;
            if (timer) {
                clearInterval(timer);
                timer = null;
            }
        };

        const write = (chunk: string) => {
            if (closed) return;
            try {
                res.write(chunk);
            } catch {
                cleanup();
            }
        };

        const finish = () => {
            if (closed) return;
            cleanup();
            try {
                res.end();
            } catch {
                // 客户端已断开
            }
        };

        // 去重指纹：忽略每帧都会变化的 updatedAt / 骑手 ETA 的绝对时刻，只在语义状态变化时推送
        const fingerprint = (snapshot: any) => JSON.stringify({
            ...snapshot,
            updatedAt: null,
            eta: snapshot?.eta
                ? { ...snapshot.eta, at: snapshot.eta.source === 'rider' ? null : snapshot.eta.at }
                : snapshot?.eta,
        });

        const emit = (snapshot: any) => {
            const fp = fingerprint(snapshot);
            if (fp === lastPayload) return;
            lastPayload = fp;
            write(`event: snapshot\ndata: ${JSON.stringify(snapshot)}\n\n`);
            if (snapshot?.flags?.isTerminal) {
                write('event: done\ndata: {}\n\n');
                finish();
            }
        };

        req.on('close', cleanup);
        res.on('close', cleanup);

        emit(first);
        if (closed) return;

        timer = setInterval(async () => {
            if (closed || busy) return;
            busy = true;
            try {
                emit(await this.fulfillment.snapshot(ctx, orderId));
            } catch {
                // 单次快照失败不中断流，等待下一轮；心跳仍保活
            } finally {
                busy = false;
                heartbeat += 1;
                if (!closed && heartbeat % 5 === 0) write(': ping\n\n');
            }
        }, 3000);
    }
}
