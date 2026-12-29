# 端口扫描与释放

[端口页](../../src/features/ports/PortsPage.tsx)连接输入、扫描和执行反馈；[端口 IPC](../../electron/ipc/ports.ts)装配系统扫描结果与进程保护标记。要改「能否结束」，查[结束服务](../../electron/services/killer.ts)中的主进程判定；要改「怎么提示」，查[进程行](../../src/features/ports/ProcessRow.tsx)、[确认弹窗](../../src/features/ports/KillConfirmDialog.tsx)和[结束反馈](../../src/features/ports/KillFeedbackList.tsx)。系统目录需额外确认，与禁止结束的进程是两种情况。

提权及持久化归[设置分表](settings.md)。

<!-- feature-map:ownership:start -->
| 路径 | 主要职责 | 关联测试 |
| --- | --- | --- |
| `src/features/ports/PortInputBar.tsx` | 端口输入和反馈；触发扫描、展示最近使用记录。 | — |
| `src/features/ports/PortsPage.tsx` | 组织端口扫描、确认、结束后的反馈与重新扫描。 | — |
| `src/features/ports/usePortScanner.ts` | 管理扫描请求，忽略因新请求到达而过期的响应。 | — |
| `src/features/ports/useRecentPorts.ts` | 通过设置通道读取、更新最近查询的端口。 | — |
| `src/features/ports/useAppInfo.ts` | 加载应用权限与平台信息，供释放端口时判断能力。 | — |
| `src/features/ports/ProcessList.tsx` | 展示扫描中、无结果、占用进程和提示；结果区以台账表头列出进程 / PID / 操作，并给出占用与可结束计数。 | — |
| `src/features/ports/ProcessRow.tsx` | 展示占用该端口的进程、连接、受保护原因及不可执行状态。 | — |
| `src/features/ports/KillConfirmDialog.tsx` | 展示单项、批量结束目标；系统目录进程需额外确认。 | — |
| `src/features/ports/KillFeedbackList.tsx` | 展示结束结果，仍在运行的进程可进入强制结束确认。 | — |
| `src/features/ports/ElevationBanner.tsx` | 展示平台相关的授权反馈和入口。 | — |
| `src/features/ports/PortGlyphs.tsx` | 提供端口列表和反馈使用的图标。 | — |
| `src/features/ports/ports-motion.ts` | 读取端口页动效时长并处理减少动态效果偏好。 | [时长解析](../../src/features/ports/ports-motion.test.ts) |
| `src/features/ports/ports-motion.test.ts` | 测试 CSS 动效时长的转换与回退。 | — |
| `src/features/ports/ports-logic.ts` | 校验端口、整理连接及结果、挑选可结束目标并识别授权提示。 | [端口业务逻辑](../../src/features/ports/ports-logic.test.ts) |
| `src/features/ports/ports-logic.test.ts` | 测试输入、端口历史、连接、可结束目标及反馈规则。 | — |
| `electron/shared/ports-ipc.ts` | 定义端口扫描、结束请求、保护标记和返回结果。 | — |
| `electron/ipc/ports.ts` | 绑定扫描与单个或批量结束入口；装配图标、保护标记和执行结果。 | — |
| `electron/services/portScanner.ts` | Windows、macOS 端口占用查询与系统输出解析，以进程为粒度汇总连接。 | [端口扫描](../../electron/services/__tests__/portScanner.test.ts) |
| `electron/services/__tests__/portScanner.test.ts` | 模拟系统命令测试输出解析、扫描和错误。 | — |
| `electron/services/killer.ts` | 区分受保护进程和系统目录，执行温和终止、强制结束和权限反馈。 | [进程保护和结束](../../electron/services/__tests__/killer.test.ts) |
| `electron/services/__tests__/killer.test.ts` | 测试保护规则、系统目录判定和模拟结束结果。 | — |
<!-- feature-map:ownership:end -->
