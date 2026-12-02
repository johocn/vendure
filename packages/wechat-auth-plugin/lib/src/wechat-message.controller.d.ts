import { Connection } from 'typeorm';
import { EventBus, ChannelService } from '@vendure/core';
export declare class WechatMessageController {
    private channelService;
    private eventBus;
    private connection;
    constructor(channelService: ChannelService, eventBus: EventBus, connection: Connection);
    private getCredentials;
    /** 渠道级凭证覆盖（仅显式传 channel 时用到，兼容单租户专属服务号） */
    private findChannelOverride;
    verify(query: {
        signature?: string;
        timestamp?: string;
        nonce?: string;
        echostr?: string;
        channel?: string;
    }): Promise<string>;
    receive(query: {
        channel?: string;
        signature?: string;
        timestamp?: string;
        nonce?: string;
        encrypt_type?: string;
        msg_signature?: string;
    }, body: any): Promise<string>;
}
