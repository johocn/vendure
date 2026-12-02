"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.WechatMessageController = void 0;
const crypto = __importStar(require("crypto"));
const common_1 = require("@nestjs/common");
const typeorm_1 = require("@nestjs/typeorm");
const typeorm_2 = require("typeorm");
const core_1 = require("@vendure/core");
const cjk_plugin_1 = require("@vendure/cjk-plugin");
const plugin_1 = require("./plugin");
const wechat_message_crypto_1 = require("./wechat-message-crypto");
const constants_1 = require("./constants");
const wechat_xml_1 = require("./wechat-xml");
const wechat_message_events_1 = require("./wechat-message.events");
let WechatMessageController = class WechatMessageController {
    constructor(channelService, eventBus, connection) {
        this.channelService = channelService;
        this.eventBus = eventBus;
        this.connection = connection;
    }
    async getCredentials(channelRef) {
        var _a, _b, _c;
        // 统一回调：不传 channel 时直接用插件级凭证（所有租户共用同一个服务号）
        const override = channelRef ? await this.findChannelOverride(channelRef) : null;
        const token = (override === null || override === void 0 ? void 0 : override.token) || ((_a = plugin_1.WechatAuthPlugin.options) === null || _a === void 0 ? void 0 : _a.token);
        const encodingAESKey = (override === null || override === void 0 ? void 0 : override.encodingAESKey) || ((_b = plugin_1.WechatAuthPlugin.options) === null || _b === void 0 ? void 0 : _b.encodingAESKey);
        const appId = (override === null || override === void 0 ? void 0 : override.appId) || ((_c = plugin_1.WechatAuthPlugin.options) === null || _c === void 0 ? void 0 : _c.appId);
        if (!token || !encodingAESKey || !appId) {
            throw new common_1.BadRequestException('WECHAT_MESSAGE_CRYPTO_NOT_CONFIGURED');
        }
        return { token, encodingAESKey, appId };
    }
    /** 渠道级凭证覆盖（仅显式传 channel 时用到，兼容单租户专属服务号） */
    async findChannelOverride(channelRef) {
        const ctx = core_1.RequestContext.empty();
        // 兼容两种写法：channel=22（渠道 ID）或 channel=t21（渠道编码）
        const channel = /^\d+$/.test(channelRef)
            ? await this.channelService.findOne(ctx, channelRef)
            : await this.connection.getRepository(core_1.Channel).findOne({ where: { code: channelRef } });
        if (!channel)
            throw new common_1.BadRequestException('Invalid channel');
        return (0, cjk_plugin_1.getAuthOverride)({ channel }, 'wechat');
    }
    async verify(query) {
        if (!query.signature || !query.timestamp || !query.nonce || !query.echostr) {
            throw new common_1.BadRequestException('Missing required query params');
        }
        const { token } = await this.getCredentials(query.channel);
        const expected = [token, query.timestamp, query.nonce].sort().join('');
        const hash = crypto.createHash('sha1').update(expected).digest('hex');
        if (hash !== query.signature)
            throw new common_1.BadRequestException('Signature mismatch');
        return query.echostr;
    }
    async receive(query, body) {
        var _a, _b;
        const { token, encodingAESKey, appId } = await this.getCredentials(query.channel);
        // body 由插件注册的 text/xml 中间件解析为字符串；兼容 JSON 转发（{Encrypt} 形式）
        const isXmlString = typeof body === 'string';
        let xml;
        if (query.encrypt_type === 'aes') {
            const encrypted = isXmlString ? (0, wechat_xml_1.parseWechatXml)(body).Encrypt : body === null || body === void 0 ? void 0 : body.Encrypt;
            if (!encrypted)
                return 'success';
            if (!query.msg_signature)
                throw new common_1.BadRequestException('Missing msg_signature');
            if (!(0, wechat_message_crypto_1.verifySignature)(token, query.timestamp, query.nonce, query.msg_signature, encrypted)) {
                throw new common_1.BadRequestException('Signature verification failed');
            }
            xml = (0, wechat_xml_1.parseWechatXml)((0, wechat_message_crypto_1.decryptMessage)(token, encodingAESKey, appId, encrypted));
        }
        else {
            // 明文模式：直接解析 XML（微信要求 5 秒内应答，解析失败也回 success 避免重试风暴）
            xml = isXmlString ? (0, wechat_xml_1.parseWechatXml)(body) : {};
        }
        if (!xml.FromUserName || !xml.MsgType)
            return 'success';
        const message = {
            // 统一回调不传 channel：留空，由助手按 openid 自动识别租户，兜底平台默认渠道
            channelToken: (_a = query.channel) !== null && _a !== void 0 ? _a : '',
            msgType: xml.MsgType,
            fromUserName: xml.FromUserName,
            toUserName: (_b = xml.ToUserName) !== null && _b !== void 0 ? _b : '',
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
            this.eventBus.publish(new wechat_message_events_1.WechatMessageEvent(message));
        }
        catch (e) {
            core_1.Logger.error(`WechatMessageEvent publish failed: ${String(e)}`, constants_1.loggerCtx);
        }
        return 'success';
    }
};
exports.WechatMessageController = WechatMessageController;
__decorate([
    (0, common_1.Get)(),
    __param(0, (0, common_1.Query)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], WechatMessageController.prototype, "verify", null);
__decorate([
    (0, common_1.Post)(),
    __param(0, (0, common_1.Query)()),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], WechatMessageController.prototype, "receive", null);
exports.WechatMessageController = WechatMessageController = __decorate([
    (0, common_1.Controller)('wechat/message'),
    __param(2, (0, typeorm_1.InjectConnection)()),
    __metadata("design:paramtypes", [core_1.ChannelService,
        core_1.EventBus,
        typeorm_2.Connection])
], WechatMessageController);
//# sourceMappingURL=wechat-message.controller.js.map