import { OnApplicationShutdown } from '@nestjs/common';
import { RequestContextService, TransactionalConnection } from '@vendure/core';
import { SubscribeMessageService } from './subscribe-message.service';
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
export declare const RIDER_LOCATION_PUSH_INTERVAL_MS: number;
export interface RiderLocationPushResult {
    scanned: number;
    sent: number;
    noQuota: number;
    skipped: number;
    failed: number;
}
export declare class RiderLocationPushJob implements OnApplicationShutdown {
    private readonly connection;
    private readonly requestContextService;
    private readonly subscribeMessageService;
    private timer;
    private bootTimer;
    private running;
    constructor(connection: TransactionalConnection, requestContextService: RequestContextService, subscribeMessageService: SubscribeMessageService);
    /** 幂等启动：重复调用不会挂第二套定时器 */
    start(intervalMs?: number): void;
    onApplicationShutdown(): void;
    /** 手动触发一轮（运维/单测），与定时轮共享单飞保护 */
    trigger(): Promise<void>;
    runOnce(): Promise<RiderLocationPushResult>;
    private tick;
}
