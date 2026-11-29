// 存量校园履约配置 → 渠道经济字段一次性回填（只补空值，不覆盖后台手工维护的数据）
import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { InjectConnection } from '@nestjs/typeorm';
import { Channel } from '@vendure/core';
import { Connection } from 'typeorm';
import { CampusFulfillmentConfig } from '../campus-fulfillment-config.entity';

@Injectable()
export class BackfillChannelEconFields implements OnApplicationBootstrap {
    constructor(@InjectConnection() private connection: Connection) {}

    async onApplicationBootstrap() {
        try {
            const configs = await this.connection.getRepository(CampusFulfillmentConfig).find();
            const channelRepo = this.connection.getRepository(Channel);
            for (const cfg of configs) {
                try {
                    const channel = await channelRepo.findOne({ where: { id: cfg.channelId as any } });
                    if (!channel) continue;
                    const cf = { ...((channel.customFields ?? {}) as any) };
                    // 只补空值，不覆盖后台手工维护的数据
                    if (cf.deliveryFee == null) cf.deliveryFee = cfg.deliveryFee ?? null;
                    if (cf.freeShippingThreshold == null) cf.freeShippingThreshold = cfg.freeShippingThreshold ?? null;
                    if (cf.deliveryMinutes == null) cf.deliveryMinutes = cfg.deliveryMinutes ?? null;
                    if (cf.minOrderAmount == null) cf.minOrderAmount = cfg.minOrderAmount ?? null;
                    await channelRepo.update(cfg.channelId as any, { customFields: cf } as any);
                } catch (e: any) {
                    // eslint-disable-next-line no-console
                    console.error('[BackfillChannelEconFields] channel', cfg.channelId, e?.message);
                }
            }
        } catch (e: any) {
            // eslint-disable-next-line no-console
            console.error('[BackfillChannelEconFields] failed:', e?.message);
        }
    }
}
