import { createDecipheriv, scryptSync } from 'crypto';
import { Injectable } from '@nestjs/common';
import { Logger, RequestContext } from '@vendure/core';

import { loggerCtx } from './constants';
import {
    SendSubscribeMessageInput,
    SendSubscribeMessageResult,
    WechatMessageProvider,
} from './wechat-message-provider';

interface AccessTokenCacheEntry {
    token: string;
    expiresAt: number;
}

interface WechatCredentials {
    appId: string;
    appSecret: string;
}

const ENC_PREFIX = 'enc:';
const TOKEN_URL = 'https://api.weixin.qq.com/cgi-bin/token';
const SEND_URL = 'https://api.weixin.qq.com/cgi-bin/message/template/send';
const SUBSCRIBE_URL = 'https://api.weixin.qq.com/cgi-bin/message/template/subscribe';
/** 一次性订阅消息标题（微信要求 15 字以内） */
const SUBSCRIBE_TITLE = '订单通知';

/**
 * 默认微信消息 Provider（服务号模板消息）。
 *
 * 微信 appId/appSecret 从 channel.customFields.authConfig 读取
 * （兼容 cjk-plugin 的 TenantAuthConfig struct，字段路径 overrides.wechat.appId/appSecret）。
 * 未带 scene 时使用普通模板消息接口 /cgi-bin/message/template/send；
 * 带 scene 时使用一次性订阅消息接口 /cgi-bin/message/template/subscribe，模板为单 content 字段。
 * 若 appSecret 被加密（前缀 enc:），使用 AUTH_SECRET 环境变量按 AES-256-GCM 解密，
 * 算法与 cjk-plugin 的 auth/crypto.ts 一致。
 *
 * access_token 按 channelId 缓存于内存，有效期内的 token 直接复用。
 */
@Injectable()
export class DefaultWechatMessageProvider implements WechatMessageProvider {
    private tokenCache = new Map<string, AccessTokenCacheEntry>();

    async getAccessToken(ctx: RequestContext, channelId: string): Promise<string> {
        const cacheKey = String(channelId);
        const cached = this.tokenCache.get(cacheKey);
        const now = Date.now();
        if (cached && cached.expiresAt - now > 60_000) {
            return cached.token;
        }

        const { appId, appSecret } = this.readCredentials(ctx);
        if (!appId || !appSecret) {
            throw new Error(
                `Wechat appId/appSecret not configured for channel ${channelId} (channel.customFields.authConfig.overrides.wechat)`,
            );
        }

        const url = `${TOKEN_URL}?grant_type=client_credential&appid=${encodeURIComponent(appId)}&secret=${encodeURIComponent(appSecret)}`;
        const resp = await fetch(url, { method: 'GET' });
        const data = (await resp.json()) as any;
        if (!data.access_token) {
            throw new Error(
                `Failed to fetch wechat access_token: errcode=${data.errcode} errmsg=${data.errmsg}`,
            );
        }

        const expiresIn = Number(data.expires_in ?? 7200);
        const entry: AccessTokenCacheEntry = {
            token: data.access_token,
            expiresAt: now + expiresIn * 1000,
        };
        this.tokenCache.set(cacheKey, entry);
        return entry.token;
    }

    async sendSubscribeMessage(
        ctx: RequestContext,
        input: SendSubscribeMessageInput,
    ): Promise<SendSubscribeMessageResult> {
        let accessToken: string;
        try {
            accessToken = await this.getAccessToken(ctx, String(ctx.channelId));
        } catch (e: any) {
            return { success: false, error: e?.message ?? String(e) };
        }

        const isOneTimeSubscribe = input.scene != null;
        const body: Record<string, unknown> = {
            touser: input.openid,
            template_id: input.templateId,
            data: input.data,
        };
        // 公众号模板消息/一次性订阅消息均只支持完整 URL 跳转，小程序页面路径不下发
        if (input.page && /^https?:\/\//i.test(input.page)) body.url = input.page;
        if (isOneTimeSubscribe) {
            body.scene = String(input.scene);
            body.title = SUBSCRIBE_TITLE;
        }
        const endpoint = isOneTimeSubscribe ? SUBSCRIBE_URL : SEND_URL;

        try {
            const resp = await fetch(`${endpoint}?access_token=${encodeURIComponent(accessToken)}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body),
            });
            const data = (await resp.json()) as any;
            if (data.errcode !== 0) {
                return {
                    success: false,
                    error: `errcode=${data.errcode} errmsg=${data.errmsg}`,
                };
            }
            return { success: true, msgId: String(data.msgid ?? '') };
        } catch (e: any) {
            return { success: false, error: e?.message ?? String(e) };
        }
    }

    /**
     * 强制刷新某 channel 的 access_token 缓存（暴露给上层在 401/invalid token 时调用）。
     */
    invalidate(channelId: string): void {
        this.tokenCache.delete(String(channelId));
    }

    private readCredentials(ctx: RequestContext): WechatCredentials {
        const authConfig = (ctx.channel as any)?.customFields?.authConfig;
        if (!authConfig) {
            return { appId: '', appSecret: '' };
        }
        const overridesJson: string | undefined = authConfig.overridesJson;
        if (!overridesJson) {
            return { appId: '', appSecret: '' };
        }
        let overrides: any;
        try {
            overrides = JSON.parse(overridesJson);
        } catch {
            Logger.warn(`Failed to parse authConfig.overridesJson for channel ${ctx.channelId}`, loggerCtx);
            return { appId: '', appSecret: '' };
        }
        const wechat = overrides?.wechat;
        if (!wechat?.appId || !wechat?.appSecret) {
            return { appId: '', appSecret: '' };
        }
        return {
            appId: wechat.appId,
            appSecret: this.maybeDecrypt(wechat.appSecret),
        };
    }

    private maybeDecrypt(value: string): string {
        if (!value || !value.startsWith(ENC_PREFIX)) return value;
        try {
            const [, ivHex, tagHex, encHex] = value.split(':');
            const iv = Buffer.from(ivHex, 'hex');
            const tag = Buffer.from(tagHex, 'hex');
            const enc = Buffer.from(encHex, 'hex');
            const decipher = createDecipheriv('aes-256-gcm', this.getCryptoKey(), iv);
            decipher.setAuthTag(tag);
            return Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
        } catch (e: any) {
            Logger.warn(`Failed to decrypt wechat appSecret: ${e?.message ?? e}`, loggerCtx);
            return '';
        }
    }

    private getCryptoKey(): Buffer {
        // 必须与 cjk-plugin 的 authSecret 回落值保持一致，否则线上未设置 AUTH_SECRET 时无法解密 appSecret
        const secret = process.env.AUTH_SECRET || 'dev-auth-secret-key';
        return scryptSync(secret, 'vendure-auth-salt', 32);
    }
}
