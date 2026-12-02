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
exports.CustomerWechatColumnMigration = void 0;
// 确保 customer 表存在微信 OpenID 列（WechatAuthPlugin 启用后需要）
// 生产 DB_SYNC=0，插件新增 customFields 时列必须提前存在，否则登录会因缺列失败。
const common_1 = require("@nestjs/common");
const typeorm_1 = require("@nestjs/typeorm");
const typeorm_2 = require("typeorm");
let CustomerWechatColumnMigration = class CustomerWechatColumnMigration {
    constructor(connection) {
        this.connection = connection;
    }
    async onApplicationBootstrap() {
        try {
            const queryRunner = this.connection.createQueryRunner();
            try {
                const ensure = async (name) => {
                    if (!(await queryRunner.hasColumn('customer', name))) {
                        await queryRunner.addColumn('customer', new typeorm_2.TableColumn({
                            name,
                            type: 'varchar(255)',
                            isNullable: true,
                        }));
                    }
                };
                await ensure('customFieldsWechatopenid');
                await ensure('customFieldsWechatminiopenid');
            }
            finally {
                await queryRunner.release();
            }
        }
        catch (e) {
            // 补列失败不阻塞启动，等待下次启动重试
            // eslint-disable-next-line no-console
            console.error('[CustomerWechatColumnMigration] failed to ensure columns:', e === null || e === void 0 ? void 0 : e.message);
        }
    }
};
exports.CustomerWechatColumnMigration = CustomerWechatColumnMigration;
exports.CustomerWechatColumnMigration = CustomerWechatColumnMigration = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, typeorm_1.InjectConnection)()),
    __metadata("design:paramtypes", [typeorm_2.Connection])
], CustomerWechatColumnMigration);
//# sourceMappingURL=migrate-customer-wechat-columns.js.map