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
exports.BackfillChannelEconFields = void 0;
// 存量校园履约配置 → 渠道经济字段一次性回填（只补空值，不覆盖后台手工维护的数据）
const common_1 = require("@nestjs/common");
const typeorm_1 = require("@nestjs/typeorm");
const core_1 = require("@vendure/core");
const typeorm_2 = require("typeorm");
const campus_fulfillment_config_entity_1 = require("../campus-fulfillment-config.entity");
let BackfillChannelEconFields = class BackfillChannelEconFields {
    constructor(connection) {
        this.connection = connection;
    }
    async onApplicationBootstrap() {
        var _a, _b, _c, _d, _e;
        try {
            const configs = await this.connection.getRepository(campus_fulfillment_config_entity_1.CampusFulfillmentConfig).find();
            const channelRepo = this.connection.getRepository(core_1.Channel);
            for (const cfg of configs) {
                try {
                    const channel = await channelRepo.findOne({ where: { id: cfg.channelId } });
                    if (!channel)
                        continue;
                    const cf = Object.assign({}, ((_a = channel.customFields) !== null && _a !== void 0 ? _a : {}));
                    // 只补空值，不覆盖后台手工维护的数据
                    if (cf.deliveryFee == null)
                        cf.deliveryFee = (_b = cfg.deliveryFee) !== null && _b !== void 0 ? _b : null;
                    if (cf.freeShippingThreshold == null)
                        cf.freeShippingThreshold = (_c = cfg.freeShippingThreshold) !== null && _c !== void 0 ? _c : null;
                    if (cf.deliveryMinutes == null)
                        cf.deliveryMinutes = (_d = cfg.deliveryMinutes) !== null && _d !== void 0 ? _d : null;
                    if (cf.minOrderAmount == null)
                        cf.minOrderAmount = (_e = cfg.minOrderAmount) !== null && _e !== void 0 ? _e : null;
                    await channelRepo.update(cfg.channelId, { customFields: cf });
                }
                catch (e) {
                    // eslint-disable-next-line no-console
                    console.error('[BackfillChannelEconFields] channel', cfg.channelId, e === null || e === void 0 ? void 0 : e.message);
                }
            }
        }
        catch (e) {
            // eslint-disable-next-line no-console
            console.error('[BackfillChannelEconFields] failed:', e === null || e === void 0 ? void 0 : e.message);
        }
    }
};
exports.BackfillChannelEconFields = BackfillChannelEconFields;
exports.BackfillChannelEconFields = BackfillChannelEconFields = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, typeorm_1.InjectConnection)()),
    __metadata("design:paramtypes", [typeorm_2.Connection])
], BackfillChannelEconFields);
//# sourceMappingURL=backfill-channel-econ-fields.js.map