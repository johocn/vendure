import { Column, Entity } from 'typeorm';
import { DeepPartial, VendureEntity } from '@vendure/core';

/**
 * 一次性订阅消息授权记录。
 *
 * 微信要求 scene 为 0-10000 的整型场景值，且同一用户同一 scene 多次授权只产生一条下发权限；
 * 因此每次授权分配一个未占用的 scene，并用 reserved 随机串作为回调精确匹配凭证
 * （reserved 会随授权链接往返，避免只凭 scene 反查产生串号）。
 */
export type WechatSubscribeSceneStatus =
    | 'pending'
    | 'authorized'
    | 'used'
    | 'failed'
    | 'cancelled';

@Entity()
export class WechatSubscribeScene extends VendureEntity {
    constructor(input?: DeepPartial<WechatSubscribeScene>) {
        super(input);
    }

    @Column() customerId: number;

    @Column({ type: 'int' }) scene: number;

    @Column({ type: 'varchar', unique: true }) reserved: string;

    @Column() templateId: string;

    @Column({ type: 'varchar', nullable: true }) openid: string | null;

    @Column({ type: 'varchar', default: 'pending' }) status: WechatSubscribeSceneStatus;

    /** 微信回调动作：confirm / cancel */
    @Column({ type: 'varchar', nullable: true }) action: string | null;

    @Column({ type: 'timestamptz', nullable: true }) authorizedAt?: Date | null;

    @Column({ type: 'timestamptz', nullable: true }) usedAt?: Date | null;

    @Column({ type: 'text', nullable: true }) errorMsg: string | null;

    @Column() channelId: number;
}
