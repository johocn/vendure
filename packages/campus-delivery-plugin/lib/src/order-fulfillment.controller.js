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
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.OrderFulfillmentController = void 0;
const common_1 = require("@nestjs/common");
const core_1 = require("@vendure/core");
const order_fulfillment_service_1 = require("./order-fulfillment.service");
/** 取 Authorization: Bearer <sessionToken> */
function readBearer(req) {
    var _a;
    const auth = String((_a = req.headers['authorization']) !== null && _a !== void 0 ? _a : '');
    return auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
}
/** 请求头可能为 string | string[]，统一取首个 */
function firstHeader(value) {
    var _a;
    if (Array.isArray(value))
        return String((_a = value[0]) !== null && _a !== void 0 ? _a : '');
    return String(value !== null && value !== void 0 ? value : '');
}
/**
 * 订单履约 SSE 实时通道（P0）。
 *
 * - 路由挂在根路径 `/fulfillment/stream?orderId=...`（与 FeishuController 一致，无 /shop-api 前缀）。
 * - 认证复用 shop session token：`Authorization: Bearer <sessionToken>` + `vendure-token`。
 * - 进程内每 3s 计算一次状态投影，内容变化才推送 snapshot；15s 心跳；终态推 done 并关闭。
 * - Nginx 需对本路径关闭 proxy_buffering（响应头已加 X-Accel-Buffering: no 兜底）。
 */
let OrderFulfillmentController = class OrderFulfillmentController {
    constructor(sessionService, channelService, fulfillment) {
        this.sessionService = sessionService;
        this.channelService = channelService;
        this.fulfillment = fulfillment;
    }
    async stream(req, res) {
        var _a, _b;
        const orderId = String((_a = req.query.orderId) !== null && _a !== void 0 ? _a : '');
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
        }
        catch (_c) {
            res.status(401).json({ message: 'CHANNEL_NOT_FOUND' });
            return;
        }
        const session = await this.sessionService.getSessionFromToken(token);
        if (!(session === null || session === void 0 ? void 0 : session.user)) {
            res.status(401).json({ message: 'UNAUTHORIZED' });
            return;
        }
        const ctx = new core_1.RequestContext({
            apiType: 'shop',
            channel,
            session,
            isAuthorized: true,
            authorizedAsOwnerOnly: false,
        });
        // 首帧兼做归属校验：未登录/非本人直接返回 JSON 错误，不进入 SSE
        let first;
        try {
            first = await this.fulfillment.snapshot(ctx, orderId);
        }
        catch (e) {
            if (e instanceof core_1.ForbiddenError) {
                res.status(403).json({ message: 'FORBIDDEN' });
            }
            else if (e instanceof core_1.UserInputError) {
                res.status(404).json({ message: 'ORDER_NOT_FOUND' });
            }
            else {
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
        (_b = res.flushHeaders) === null || _b === void 0 ? void 0 : _b.call(res);
        let closed = false;
        let busy = false;
        let heartbeat = 0;
        let lastPayload = '';
        let timer = null;
        const cleanup = () => {
            if (closed)
                return;
            closed = true;
            if (timer) {
                clearInterval(timer);
                timer = null;
            }
        };
        const write = (chunk) => {
            if (closed)
                return;
            try {
                res.write(chunk);
            }
            catch (_a) {
                cleanup();
            }
        };
        const finish = () => {
            if (closed)
                return;
            cleanup();
            try {
                res.end();
            }
            catch (_a) {
                // 客户端已断开
            }
        };
        // 去重指纹：忽略每帧都会变化的 updatedAt / 骑手 ETA 的绝对时刻，只在语义状态变化时推送
        const fingerprint = (snapshot) => JSON.stringify(Object.assign(Object.assign({}, snapshot), { updatedAt: null, eta: (snapshot === null || snapshot === void 0 ? void 0 : snapshot.eta)
                ? Object.assign(Object.assign({}, snapshot.eta), { at: snapshot.eta.source === 'rider' ? null : snapshot.eta.at }) : snapshot === null || snapshot === void 0 ? void 0 : snapshot.eta }));
        const emit = (snapshot) => {
            var _a;
            const fp = fingerprint(snapshot);
            if (fp === lastPayload)
                return;
            lastPayload = fp;
            write(`event: snapshot\ndata: ${JSON.stringify(snapshot)}\n\n`);
            if ((_a = snapshot === null || snapshot === void 0 ? void 0 : snapshot.flags) === null || _a === void 0 ? void 0 : _a.isTerminal) {
                write('event: done\ndata: {}\n\n');
                finish();
            }
        };
        req.on('close', cleanup);
        res.on('close', cleanup);
        emit(first);
        if (closed)
            return;
        timer = setInterval(async () => {
            if (closed || busy)
                return;
            busy = true;
            try {
                emit(await this.fulfillment.snapshot(ctx, orderId));
            }
            catch (_a) {
                // 单次快照失败不中断流，等待下一轮；心跳仍保活
            }
            finally {
                busy = false;
                heartbeat += 1;
                if (!closed && heartbeat % 5 === 0)
                    write(': ping\n\n');
            }
        }, 3000);
    }
};
exports.OrderFulfillmentController = OrderFulfillmentController;
__decorate([
    (0, common_1.Get)('stream'),
    __param(0, (0, common_1.Req)()),
    __param(1, (0, common_1.Res)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], OrderFulfillmentController.prototype, "stream", null);
exports.OrderFulfillmentController = OrderFulfillmentController = __decorate([
    (0, common_1.Controller)('fulfillment'),
    __metadata("design:paramtypes", [core_1.SessionService,
        core_1.ChannelService,
        order_fulfillment_service_1.OrderFulfillmentService])
], OrderFulfillmentController);
//# sourceMappingURL=order-fulfillment.controller.js.map