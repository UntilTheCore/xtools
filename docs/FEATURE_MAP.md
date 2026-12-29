# xtools 功能地图

从要改变的行为出发。先看下表，在对应分表中确认入口、实现和测试。渲染层负责界面与交互；跨进程状态、持久化及系统操作由 Electron 主进程负责。

| 要改什么 | 从哪里开始 | 到哪里验证 |
| --- | --- | --- |
| 清理目标、目录过滤或开始按钮条件 | [清理流程](../src/features/cleanup/useCleanupFlow.ts) → [目标与启用规则](../src/features/cleanup/cleanup-model.ts) → [文件扫描](../electron/services/scanner.ts)；见[文件清理](features/cleanup.md) | [清理规则](../src/features/cleanup/cleanup-model.test.ts)、[扫描与异常](../electron/services/__tests__/scanner.test.ts) |
| 清理执行进度、水波纹动画或删除中退出确认 | [执行面板](../src/features/cleanup/ExecutionPanel.tsx) → [进度计算](../src/features/cleanup/progress-model.ts)、[水波纹进度条](../src/features/cleanup/RippleProgress.tsx)；退出保护在[退出闸门](../electron/ipc/quitGuardCore.ts)与[确认弹窗](../src/features/cleanup/QuitConfirmDialog.tsx) | [进度计算](../src/features/cleanup/progress-model.test.ts)、[退出保护](../electron/ipc/__tests__/quitGuard.test.ts) |
| 清理审计结果展示、大志读取或保留期限 | [审计弹窗](../src/features/cleanup/AuditLogDialog.tsx) → [结果文案与排序](../src/features/cleanup/auditFormat.ts)；读取和清空经[审计 IPC](../electron/ipc/audit.ts)，保留规则在[日志服务](../electron/services/auditLog.ts) | [审计格式](../src/features/cleanup/auditFormat.test.ts)、[审计存储](../electron/services/__tests__/auditLog.test.ts) |
| 端口扫描、占用进程和过期结果 | [端口页](../src/features/ports/PortsPage.tsx) → [扫描请求状态](../src/features/ports/usePortScanner.ts) → [主进程扫描](../electron/services/portScanner.ts)；见[端口释放](features/ports.md) | [扫描与系统输出解析](../electron/services/__tests__/portScanner.test.ts)、[端口输入与结果](../src/features/ports/ports-logic.test.ts) |
| 端口进程结束保护、操作按钮或确认条件 | [进程行](../src/features/ports/ProcessRow.tsx)和[确认弹窗](../src/features/ports/KillConfirmDialog.tsx)使用[端口 IPC](../electron/ipc/ports.ts)的扫描结果；主进程在[进程结束服务](../electron/services/killer.ts)实际结束前再次判定 | [主进程保护与执行](../electron/services/__tests__/killer.test.ts)、[批量目标与反馈](../src/features/ports/ports-logic.test.ts) |
| 关机失败反馈、打开日志或日志写入失败 | [关机卡片](../src/features/system-tools/ShutdownCard.tsx) → [提示和反馈文案](../src/features/system-tools/shutdownLogic.ts)；[关机 IPC](../electron/ipc/shutdown.ts)处理打开日志，[调度核心](../electron/services/shutdownSchedulerCore.ts)决定失败通知，[失败日志服务](../electron/services/shutdownFailureLog.ts)负责记录 | [界面反馈规则](../src/features/system-tools/shutdownLogic.test.ts)、[调度核心](../electron/services/__tests__/shutdownScheduler.test.ts)、[打开日志](../electron/ipc/__tests__/shutdown.test.ts)、[日志保留](../electron/services/__tests__/shutdownFailureLog.test.ts) |
| 安排、延期、取消关机或优雅关机准备 | [关机卡片](../src/features/system-tools/ShutdownCard.tsx) → [关机 IPC](../electron/ipc/shutdown.ts) → [调度核心](../electron/services/shutdownSchedulerCore.ts)和[优雅关机协调](../electron/services/gracefulShutdown.ts)；见[系统工具](features/system-tools.md) | [定时与失败状态](../electron/services/__tests__/shutdownScheduler.test.ts)、[界面时间计算](../src/features/system-tools/shutdownLogic.test.ts)、[VMware 适配](../electron/services/__tests__/vmware.test.ts) |
| 改主题、默认设置或授权入口 | [设置页](../src/features/settings/SettingsPage.tsx) → [主题状态](../src/app/theme.ts)或[权限区](../src/features/settings/PrivilegeSection.tsx)；默认值和保存见[配置契约](../electron/shared/settings-ipc.ts)、[持久化](../electron/services/settings.ts) | [设置字段规则](../src/features/settings/settingsLogic.test.ts)只覆盖输入校验和列表编辑；主题、授权按改动场景验证 |
| 加页面、改托盘或跨进程通信 | [导航状态](../src/app/nav.ts)、[页面分配](../src/app/Workspace.tsx)、[桌面入口与托盘](../electron/main.ts)；通道沿[渲染 IPC](../src/lib/ipc.ts) → [预加载桥](../electron/preload.ts) → [主进程注册](../electron/ipc/index.ts)定位 | [导航状态](../src/app/nav.test.ts)；通道验证应以对应功能分表为准 |

## 功能分表

<!-- feature-map:sections:start -->
- [文件清理与操作审计](features/cleanup.md)
- [端口扫描与释放](features/ports.md)
- [系统工具与关机](features/system-tools.md)
- [设置、权限与主题](features/settings.md)
- [应用外壳与通信](features/shell.md)
- [工程和发布](features/engineering.md)
<!-- feature-map:sections:end -->

## 覆盖与维护

覆盖 [src](../src/) 和 [electron](../electron/) 下的源码及测试。构建输出、发行产物、第三方依赖和运行日志不在覆盖范围；工程分表只登记常用工程入口。目录级条目用于职责一致的通用组件或资源；业务代码逐文件归属，共用模块用链接交叉引用。

业务行为或能力变化时，在同一份变更中同步导航和功能说明。维护义务与项目验证命令见 [AGENTS.md](../AGENTS.md)；机器覆盖范围见[地图配置](../feature-map.config.json)。通过结构校验后，仍需按源码复核功能说明和测试指引。
