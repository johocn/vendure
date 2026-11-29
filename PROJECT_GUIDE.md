# 项目文档入口

本仓库属于 `d:\zhao` mono 工作区，完整开发文档不在本仓库内：

- 文档总览：`../docs/README.md`
- 电商项目入口：`../docs/projects/vendure/README.md`

必读篇目：

- `../docs/projects/vendure/02-backend.md`：启动装配、插件范式、数据库/迁移、鉴权
- `../docs/projects/vendure/03-backend-domains.md`：cjk / campus-delivery / onebridge 业务地图
- `../docs/projects/vendure/07-conventions-and-pitfalls.md`：自定义字段列名、插件顺序、常见坑
- `../docs/projects/vendure/08-dev-checklist.md`：开发与发布检查清单

常用命令：

```powershell
cd d:\zhao\vendure
pnpm install
pnpm --filter @vendure/dev-server dev
.\build-prod.ps1
```

注意：本仓库的 `docs/` 是 Vendure 官方文档包 `@vendure/docs`，不要将项目文档写入其中，避免污染上游结构。
