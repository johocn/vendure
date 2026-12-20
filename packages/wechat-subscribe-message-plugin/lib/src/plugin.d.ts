import { OnApplicationBootstrap, Type } from '@nestjs/common';
import { EventBus } from '@vendure/core';
import { RiderLocationPushJob } from './rider-location-push.job';
import { SubscribeMessageService } from './subscribe-message.service';
import { WechatSubscribeMessagePluginOptions } from './types';
export declare class WechatSubscribeMessagePlugin implements OnApplicationBootstrap {
    private options;
    private subscribeMessageService;
    private riderLocationPushJob;
    private eventBus;
    private static options;
    constructor(options: WechatSubscribeMessagePluginOptions, subscribeMessageService: SubscribeMessageService, riderLocationPushJob: RiderLocationPushJob, eventBus: EventBus);
    static init(options?: WechatSubscribeMessagePluginOptions): Type<WechatSubscribeMessagePlugin>;
    onApplicationBootstrap(): Promise<void>;
    private handleOrderPaid;
    private handleOrderShipped;
    private handleOrderDelivered;
    private handleOrderRefunded;
}
