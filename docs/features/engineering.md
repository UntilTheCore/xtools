# 工程和发布

改开发命令从[工程清单](../../package.json)开始。构建产物由[Vite 渲染构建](../../vite.config.ts)和[主进程构建](../../tsup.config.ts)生成，[发布配置](../../electron-builder.yml)负责安装包。[测试配置](../../vitest.config.ts)覆盖渲染与主进程测试。地图的完成条件和更新时机由[仓库规则](../../AGENTS.md)规定。

<!-- feature-map:ownership:start -->
| 路径 | 主要职责 | 关联测试 |
| --- | --- | --- |
| `AGENTS.md` | 项目内的功能地图定位、同步和验收要求。 | — |
| `feature-map.config.json` | 指定地图索引、分表、覆盖根和排除规则。 | — |
| `scripts/check-feature-map.mjs` | 以本仓配置检查地图路径、归属、索引和声明覆盖范围。 | — |
| `scripts/dev-electron.mjs` | 开发模式启动 Electron 并监听 `dist-electron` 构建产物，主进程重建后自动重启，避免渲染层与主进程代码版本不一致。 | — |
| `package.json` | 依赖声明与开发、测试、地图校验、构建和打包入口。 | — |
| `index.html` | 渲染进程页面外壳及脚本加载入口。 | — |
| `vite.config.ts` | 渲染进程开发服务器、资源和生产构建配置。 | — |
| `tsup.config.ts` | Electron 主进程和预加载入口构建配置。 | — |
| `vitest.config.ts` | Vitest 测试范围、执行环境与导入别名。 | — |
| `electron-builder.yml` | 桌面应用包的包含文件、资源、Windows 和 macOS 产物配置。 | — |
| `scripts/generate-icons.mjs` | 生成打包和托盘使用的应用图标。 | — |
| `scripts/sign-macos.sh` | 为已有 macOS 应用包执行 ad-hoc 签名。 | — |
| `resources/icons/` | 安装包、桌面图标及系统托盘所用的图标资产。 | — |
<!-- feature-map:ownership:end -->
