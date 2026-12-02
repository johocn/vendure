import { DeepPartial, VendureEntity } from '@vendure/core';
/**
 * 一次性订阅消息授权记录。
 *
 * 微信要求 scene 为 0-10000 的整型场景值，且同一用户同一 scene 多次授权只产生一条下发权限；
 * 因此每次授权分配一个未占用的 scene，并用 reserved 随机串作为回调精确匹配凭证
 * （reserved 会随授权链接往返，避免只凭 scene 反查产生串号）。
 */
export type WechatSubscribeSceneStatus = 'pending' | 'authorized' | 'used' | 'failed' | 'cancelled';
export declare class WechatSubscribeScene extends VendureEntity {
    constructor(input?: DeepPartial<WechatSubscribeScene>);
    customerId: number;
    scene: number;
    reserved: string;
    templateId: string;
    openid: string | null;
    status: WechatSubscribeSceneStatus;
    /** 微信回调动作：confirm / cancel */
    action: string | null;
    authorizedAt?: Date | null;
    usedAt?: Date | null;
    errorMsg: string | null;
    channelId: number;
}
