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
Object.defineProperty(exports, "__esModule", { value: true });
exports.WechatSubscribeScene = void 0;
const typeorm_1 = require("typeorm");
const core_1 = require("@vendure/core");
let WechatSubscribeScene = class WechatSubscribeScene extends core_1.VendureEntity {
    constructor(input) {
        super(input);
    }
};
exports.WechatSubscribeScene = WechatSubscribeScene;
__decorate([
    (0, typeorm_1.Column)(),
    __metadata("design:type", Number)
], WechatSubscribeScene.prototype, "customerId", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'int' }),
    __metadata("design:type", Number)
], WechatSubscribeScene.prototype, "scene", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'varchar', unique: true }),
    __metadata("design:type", String)
], WechatSubscribeScene.prototype, "reserved", void 0);
__decorate([
    (0, typeorm_1.Column)(),
    __metadata("design:type", String)
], WechatSubscribeScene.prototype, "templateId", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'varchar', nullable: true }),
    __metadata("design:type", Object)
], WechatSubscribeScene.prototype, "openid", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'varchar', default: 'pending' }),
    __metadata("design:type", String)
], WechatSubscribeScene.prototype, "status", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'varchar', nullable: true }),
    __metadata("design:type", Object)
], WechatSubscribeScene.prototype, "action", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'timestamptz', nullable: true }),
    __metadata("design:type", Object)
], WechatSubscribeScene.prototype, "authorizedAt", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'timestamptz', nullable: true }),
    __metadata("design:type", Object)
], WechatSubscribeScene.prototype, "usedAt", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'text', nullable: true }),
    __metadata("design:type", Object)
], WechatSubscribeScene.prototype, "errorMsg", void 0);
__decorate([
    (0, typeorm_1.Column)(),
    __metadata("design:type", Number)
], WechatSubscribeScene.prototype, "channelId", void 0);
exports.WechatSubscribeScene = WechatSubscribeScene = __decorate([
    (0, typeorm_1.Entity)(),
    __metadata("design:paramtypes", [Object])
], WechatSubscribeScene);
//# sourceMappingURL=wechat-subscribe-scene.entity.js.map