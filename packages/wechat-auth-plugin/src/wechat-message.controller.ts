import * as crypto from 'crypto';
import { Controller, Get, Post, Query, Body, BadRequestException } from '@nestjs/common';
import { InjectConnection } from '@nestjs/typeorm';
import { Connection } from 'typeorm';
import { Channel, EventBus, Logger, RequestContext, ChannelService } from '@vendure/core';
import { getAuthOverride } from '@vendure/cjk-plugin';
import { WechatAuthPlugin } from './plugin';
import { decryptMessage, verifySignature } from './wechat-message-crypto';
import { loggerCtx } from './constants';
import { parseWechatXml } from './wechat-xml';
import { WechatInboundMessage, WechatMessageEvent } from './wechat-message.events';

@Controller('wechat/message')
export class WechatMessageController {
    constructor(
        private channelService: ChannelService,
        private eventBus: EventBus,
        @InjectConnection() private connection: Connection,
    ) {}

    private async getCredentials(channelRef?: string) {
        // 统一回调：不传 channel 时直接用插件级凭证（所有租户共用同一个服务号）
        const override = channelRef ? await this.findChannelOverride(channelRef) : null;
        const token = override?.token || WechatAuthPlugin.options?.token;
        const encodingAESKey = override?.encodingAESKey || WechatAuthPlugin.options?.encodingAESKey;
        const appId = override?.appId || WechatAuthPlugin.options?.appId;
        if (!token || !encodingAESKey || !appId) {
            throw new BadRequestException('WECHAT_MESSAGE_CRYPTO_NOT_CONFIGURED');
        }
        return { token, encodingAESKey, appId };
    }

    /** 渠道级凭证覆盖（仅显式传 channel 时用到，兼容单租户专属服务号） */
    private async findChannelOverride(channelRef: string) {
        const ctx = RequestContext.empty();
        // 兼容两种写法：channel=22（渠道 ID）或 channel=t21（渠道编码）
        const channel = /^\d+$/.test(channelRef)
            ? await this.channelService.findOne(ctx, channelRef as any)
            : await this.connection.getRepository(Channel).findOne({ where: { code: channelRef } });
        if (!channel) throw new BadRequestException('Invalid channel');
        return getAuthOverride({ channel } as any, 'wechat');
    }

    @Get()
    async verify(@Query() query: { signature?: string; timestamp?: string; nonce?: string; echostr?: string; channel?: string }) {
        if (!query.signature || !query.timestamp || !query.nonce || !query.echostr) {
            throw new BadRequestException('Missing required query params');
        }
        const { token } = await this.getCredentials(query.channel);
        const expected = [token, query.timestamp, query.nonce].sort().join('');
        const hash = crypto.createHash('sha1').update(expected).digest('hex');
        if (hash !== query.signature) throw new BadRequestException('Signature mismatch');
        return query.echostr;
    }

    @Post()
    async receive(@Query() query: { channel?: string; signature?: string; timestamp?: string; nonce?: string; encrypt_type?: string; msg_signature?: string }, @Body() body: any) {
        const { token, encodingAESKey, appId } = await this.getCredentials(query.channel);
        // body 由插件注册的 text/xml 中间件解析为字符串；兼容 JSON 转发（{Encrypt} 形式）
        const isXmlString = typeof body === 'string';
        let xml: Record<string, string>;
        if (query.encrypt_type === 'aes') {
            const encrypted = isXmlString ? parseWechatXml(body).Encrypt : body?.Encrypt;
            if (!encrypted) return 'success';
            if (!query.msg_signature) throw new BadRequestException('Missing msg_signature');
            if (!verifySignature(token, query.timestamp!, query.nonce!, query.msg_signature, encrypted)) {
                throw new BadRequestException('Signature verification failed');
            }
            xml = parseWechatXml(decryptMessage(token, encodingAESKey, appId, encrypted));
        } else {
            // 明文模式：直接解析 XML（微信要求 5 秒内应答，解析失败也回 success 避免重试风暴）
            xml = isXmlString ? parseWechatXml(body) : {};
        }
        if (!xml.FromUserName || !xml.MsgType) return 'success';
        const message: WechatInboundMessage = {
            // 统一回调不传 channel：留空，由助手按 openid 自动识别租户，兜底平台默认渠道
            channelToken: query.channel ?? '',
            msgType: xml.MsgType,
            fromUserName: xml.FromUserName,
            toUserName: xml.ToUserName ?? '',
            content: xml.Content,
            msgId: xml.MsgId,
            event: xml.Event,
            eventKey: xml.EventKey,
            createTime: xml.CreateTime ? Number(xml.CreateTime) : undefined,
            latitude: xml.Location_X ? Number(xml.Location_X) : undefined,
            longitude: xml.Location_Y ? Number(xml.Location_Y) : undefined,
            scale: xml.Scale ? Number(xml.Scale) : undefined,
            label: xml.Label,
        };
        try {
            this.eventBus.publish(new WechatMessageEvent(message));
        } catch (e) {
            Logger.error(`WechatMessageEvent publish failed: ${String(e)}`, loggerCtx);
        }
        return 'success';
    }
}
