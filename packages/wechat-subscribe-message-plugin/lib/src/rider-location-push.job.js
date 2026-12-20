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
Object.defineProperty(exports, "__esModule", { value: true });
exports.RiderLocationPushJob = exports.RIDER_LOCATION_PUSH_INTERVAL_MS = void 0;
const common_1 = require("@nestjs/common");
const core_1 = require("@vendure/core");
const constants_1 = require("./constants");
const subscribe_message_service_1 = require("./subscribe-message.service");
/**
 * 骑手位置提醒推送（一次性订阅）。
 *
 * 需求：微信服务号一次性订阅消息，顾客订阅后每 5 分钟收到一条「骑手位置」提醒。
 * 微信一次性订阅的硬限制是「一次授权 = 一条下发权限」，所以这里不做无限推送：
 * 每轮对在途订单尝试下发一条，有配额（用户授权过同模板）才真正发出并消耗配额，
 * 配额用尽后自然停止，由 C 端提示用户再次订阅。
 *
 * 因此 5 分钟的定时轮次本身就是幂等边界：同一订单每轮最多消耗一条配额，
 * 不会因为进程重启或重复触发而在一轮内重复推送。
 */
exports.RIDER_LOCATION_PUSH_INTERVAL_MS = 5 * 60 * 1000;
/** 首轮延迟：等迁移补列与 DB 连接稳定后再跑 */
const BOOT_DELAY_MS = 120 * 1000;
/** 单轮最多处理订单数，避免慢轮次拖长 */
const SCAN_LIMIT = 50;
let RiderLocationPushJob = class RiderLocationPushJob {
    constructor(connection, requestContextService, subscribeMessageService) {
        this.connection = connection;
        this.requestContextService = requestContextService;
        this.subscribeMessageService = subscribeMessageService;
        this.timer = null;
        this.bootTimer = null;
        this.running = false;
    }
    /** 幂等启动：重复调用不会挂第二套定时器 */
    start(intervalMs = exports.RIDER_LOCATION_PUSH_INTERVAL_MS) {
        var _a, _b, _c, _d;
        if (this.timer || this.bootTimer)
            return;
        if (BOOT_DELAY_MS > 0) {
            this.bootTimer = setTimeout(() => {
                this.bootTimer = null;
                void this.tick();
            }, BOOT_DELAY_MS);
            (_b = (_a = this.bootTimer).unref) === null || _b === void 0 ? void 0 : _b.call(_a);
        }
        this.timer = setInterval(() => void this.tick(), intervalMs);
        (_d = (_c = this.timer).unref) === null || _d === void 0 ? void 0 : _d.call(_c);
    }
    onApplicationShutdown() {
        if (this.bootTimer)
            clearTimeout(this.bootTimer);
        if (this.timer)
            clearInterval(this.timer);
        this.bootTimer = null;
        this.timer = null;
    }
    /** 手动触发一轮（运维/单测），与定时轮共享单飞保护 */
    async trigger() {
        await this.tick();
    }
    async runOnce() {
        var _a, _b;
        const result = { scanned: 0, sent: 0, noQuota: 0, skipped: 0, failed: 0 };
        const rows = (await this.connection.rawConnection.query(`SELECT o.id, o.code, o."customerId" AS "customerId",
                    (SELECT oc."channelId" FROM order_channels_channel oc
                       JOIN channel c ON c.id = oc."channelId"
                      WHERE oc."orderId" = o.id
                      ORDER BY (c."customFieldsRiderlocationtemplateid" IS NULL), oc."channelId"
                      LIMIT 1) AS "channelId"
               FROM "order" o
              WHERE o.state <> 'Cancelled'
                AND o."customFieldsDeliverystatus" IN ('assigned', 'in_progress')
                AND o."customFieldsRiderlat" IS NOT NULL
                AND o."customFieldsRiderlng" IS NOT NULL
              ORDER BY o."updatedAt" DESC
              LIMIT ${SCAN_LIMIT}`));
        result.scanned = rows.length;
        // 同一轮内同一渠道只查一次渠道实体（RequestContextService 只接受 Channel 实体或 token）
        const channels = new Map();
        for (const row of rows) {
            if (!row.channelId || !row.customerId) {
                result.skipped += 1;
                continue;
            }
            try {
                if (!channels.has(row.channelId)) {
                    channels.set(row.channelId, (_a = (await this.connection.rawConnection.getRepository(core_1.Channel).findOne({
                        where: { id: row.channelId },
                    }))) !== null && _a !== void 0 ? _a : null);
                }
                const channel = channels.get(row.channelId);
                if (!channel) {
                    result.skipped += 1;
                    continue;
                }
                const ctx = await this.requestContextService.create({
                    apiType: 'admin',
                    channelOrToken: channel,
                });
                const res = await this.subscribeMessageService.sendRiderLocationMessage(ctx, row);
                if (res === 'sent')
                    result.sent += 1;
                else if (res === 'no_quota' || res === 'no_template')
                    result.noQuota += 1;
                else
                    result.failed += 1;
            }
            catch (e) {
                // 单条异常不影响其余订单
                result.failed += 1;
                core_1.Logger.error(`骑手位置提醒推送失败 order=${row.code}: ${String((_b = e === null || e === void 0 ? void 0 : e.message) !== null && _b !== void 0 ? _b : e)}`, constants_1.loggerCtx);
            }
        }
        if (result.sent > 0) {
            core_1.Logger.info(`骑手位置提醒轮次：扫描 ${result.scanned}，下发 ${result.sent}，无配额/无模板 ${result.noQuota}，失败 ${result.failed}`, constants_1.loggerCtx);
        }
        return result;
    }
    async tick() {
        var _a;
        if (this.running)
            return;
        this.running = true;
        try {
            await this.runOnce();
        }
        catch (e) {
            core_1.Logger.error(`骑手位置提醒轮次异常: ${String((_a = e === null || e === void 0 ? void 0 : e.message) !== null && _a !== void 0 ? _a : e)}`, constants_1.loggerCtx);
        }
        finally {
            this.running = false;
        }
    }
};
exports.RiderLocationPushJob = RiderLocationPushJob;
exports.RiderLocationPushJob = RiderLocationPushJob = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [core_1.TransactionalConnection,
        core_1.RequestContextService,
        subscribe_message_service_1.SubscribeMessageService])
], RiderLocationPushJob);
//# sourceMappingURL=rider-location-push.job.js.map