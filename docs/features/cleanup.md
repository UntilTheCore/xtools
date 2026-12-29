# 文件清理与操作审计

[清理页](../../src/features/cleanup/CleanupPage.tsx)与[交互流程](../../src/features/cleanup/useCleanupFlow.ts)负责组织扫描、确认、执行、取消与结果。待处理路径的拖放区融合拖入与点击选择：点击打开主进程文件夹选择对话框（[对话框 IPC](../../electron/ipc/dialog.ts)，`openDirectory` + `multiSelections`），拖入仍接受文件或文件夹。目录名过滤支持多个名称（按并集匹配），页面加载时默认填入设置中的 `lastDirNames`，开始执行时记录本次集合；执行完成后当前输入保留。[目标规则](../../src/features/cleanup/cleanup-model.ts)计算扫描后能执行的目标；实际操作由[清理 IPC](../../electron/ipc/cleanup.ts)协调扫描与删除服务。删除结果经同一 IPC 写入[审计服务](../../electron/services/auditLog.ts)，弹窗展示用独立的[格式化逻辑](../../src/features/cleanup/auditFormat.ts)。

删除前不再做总量统计，确认后直接执行：[进度计算](../../src/features/cleanup/progress-model.ts)按目标项数计算百分比（已完成目标 / 总目标数）。执行态正在删除的条目用 [gsap](https://gsap.com/) 驱动的[水波纹进度条](../../src/features/cleanup/RippleProgress.tsx)展示从左向右的推进，减少动态效果时退化为静态填充。

删除大小记在审计条目的 `detail.freedBytes`：永久删除为删除文件大小之和；回收站模式复用扫描阶段的文件数与字节数（[目标统计](../../src/features/cleanup/cleanup-model.ts)的 `buildTargetStats`），目录名过滤命中目录没有内部统计时由[统计服务](../../electron/services/stat.ts)在移入回收站前补一次遍历（并发 lstat）。审计弹窗的"大小"列读该字段，缺失时显示 `—`。

删除进行中退出应用时，[退出保护闸门](../../electron/ipc/quitGuardCore.ts)在 `before-quit` 拦截退出：恢复并聚焦主窗口，经 `openQuitConfirm` 请求渲染进程弹出[退出确认弹窗](../../src/features/cleanup/QuitConfirmDialog.tsx)并展示当前进度；用户确认后取消删除、等待删除循环收尾再退出，取消则留在应用内继续删除；渲染进程无响应时主进程以原生弹窗兜底。关闭窗口仍只是隐藏到托盘，不触发该确认。

清理设置存储及默认值归[设置分表](settings.md)；跨进程桥接归[应用外壳](shell.md)。

<!-- feature-map:ownership:start -->
| 路径 | 主要职责 | 关联测试 |
| --- | --- | --- |
| `src/features/cleanup/CleanupPage.tsx` | 渲染清理页：顶部工具栏（删除范围摘要、永久删除、开始执行、审计日志、高级设置），按待处理路径 → 执行/结果 → 目录名过滤 → 匹配目录 → 跳过后缀排列；挂载退出确认弹窗。 | — |
| `src/features/cleanup/useCleanupFlow.ts` | 管理页面扫描、删除进度、执行取消、失败重试、退出确认回复和设置副作用。 | — |
| `src/features/cleanup/cleanup-model.ts` | 纯逻辑：路径去重、目录名集合、目标计算、开始条件、异常行、执行结果汇总、目标统计与进度摘要文案。 | [清理规则](../../src/features/cleanup/cleanup-model.test.ts) |
| `src/features/cleanup/cleanup-model.test.ts` | 测试扫描匹配结果、目标、开始规则、状态、汇总和进度摘要文案。 | — |
| `src/features/cleanup/progress-model.ts` | 纯逻辑：按目标项数计算进度百分比、封顶与进度宽度文本。 | [进度计算](../../src/features/cleanup/progress-model.test.ts) |
| `src/features/cleanup/progress-model.test.ts` | 测试按目标项数计算百分比、封顶和非法值。 | — |
| `src/features/cleanup/StagingPanel.tsx` | 拖放区融合拖入与点击选择（点击打开文件夹选择，悬停与拖入时虚线高亮），以台账列展示类型、路径、文件数、大小与汇总。 | — |
| `src/features/cleanup/DirNamePanel.tsx` | 目录名过滤集合：token 输入（回车/添加确认）、逐个/清空快捷删除、常用目录芯片切换、当前删除范围摘要。 | — |
| `src/features/cleanup/AbnormalPanel.tsx` | 展示扫描命中与异常，异常优先排序，逐项排除或确认，超过 20 项时折叠。 | — |
| `src/features/cleanup/SkipExtPanel.tsx` | 控制后缀扫描、选择与组合；为重新扫描提供提示；未启用时仅显示标题行。 | — |
| `src/features/cleanup/ConfirmDialog.tsx` | 执行前确认、目标摘要及永久删除开关。 | — |
| `src/features/cleanup/ExecutionPanel.tsx` | 展示删除中逐项状态、汇总进度文案与水波纹进度，提供取消入口。 | — |
| `src/features/cleanup/RippleProgress.tsx` | gsap 驱动的从左向右水波纹进度条：进度前沿补间推进、处理中波纹环循环扩散，减少动态效果时退化为静态填充。 | — |
| `src/features/cleanup/QuitConfirmDialog.tsx` | 删除进行中退出应用的应用内确认弹窗，展示当前进度并回复继续退出 / 取消退出。 | — |
| `src/features/cleanup/quitConfirmRequest.ts` | 主进程退出确认请求的渲染进程外部 store：写入、读取、清除与订阅。 | — |
| `src/features/cleanup/ResultPanel.tsx` | 展示结果统计清单、逐项状态与错误摘要、提权引导，提供重试；回收站模式显示已移入的文件数与大小。 | — |
| `src/features/cleanup/StatusIcon.tsx` | 统一清理项状态图标、标签及其动效。 | — |
| `src/features/cleanup/motion.ts` | 清理页动效时长与减少动态效果时的回退。 | — |
| `src/features/cleanup/usePrefersReducedMotion.ts` | 读取并订阅系统减少动态效果偏好。 | — |
| `src/features/cleanup/advanced/AdvancedSettingsDialog.tsx` | 组织删除与安全、常用列表两类高级设置。 | — |
| `src/features/cleanup/advanced/SafetySection.tsx` | 管理永久删除、异常阈值与过滤区，校验阈值输入。 | — |
| `src/features/cleanup/advanced/DirFilterPanel.tsx` | 配置目录名匹配时跳过的目录与开关。 | — |
| `src/features/cleanup/advanced/ListsSection.tsx` | 汇总常用目录名与常用跳过组合设置。 | — |
| `src/features/cleanup/advanced/CommonDirNamesPanel.tsx` | 编辑用于清理页面的常用移除目录名。 | — |
| `src/features/cleanup/advanced/SkipCombosPanel.tsx` | 编辑、重命名或删除常用跳过组合。 | — |
| `electron/shared/cleanup-ipc.ts` | 定义扫描、取消、执行、进度、退出确认、异常原因与结果契约。 | — |
| `electron/ipc/cleanup.ts` | 注册扫描与删除入口，追踪取消和进度，写入删除审计；回收站模式复用扫描统计并在缺失时补遍历；接入退出保护闸门。 | [清理 IPC](../../electron/ipc/__tests__/cleanup.test.ts) |
| `electron/ipc/__tests__/cleanup.test.ts` | 用测试目录验证删除 IPC 的进度百分比、回收站大小与文件数。 | — |
| `electron/ipc/quitGuardCore.ts` | 纯逻辑退出保护闸门：删除进行中拦截退出、发送确认请求、等待答复与超时原生兜底。 | [退出保护](../../electron/ipc/__tests__/quitGuard.test.ts) |
| `electron/ipc/__tests__/quitGuard.test.ts` | 验证退出保护闸门的拦截、确认、取消、超时兜底与重复触发。 | — |
| `electron/services/scanner.ts` | 统计路径和后缀、匹配目录名、限制扫描并标记异常。 | [扫描规则](../../electron/services/__tests__/scanner.test.ts) |
| `electron/services/__tests__/scanner.test.ts` | 测试统计、链接、目录匹配、深度、异常和取消。 | — |
| `electron/services/deleter.ts` | 决定永久删除、回收站与后缀跳过的实际文件系统结果。 | [删除规则](../../electron/services/__tests__/deleter.test.ts) |
| `electron/services/__tests__/deleter.test.ts` | 用测试目录验证删除、后缀、只读链接、取消和失败结果。 | — |
| `electron/services/stat.ts` | 统计目标下的文件数与字节数（并发 lstat），供回收站模式补齐大小。 | [目标统计](../../electron/services/__tests__/stat.test.ts) |
| `electron/services/__tests__/stat.test.ts` | 用测试目录验证文件数与字节数统计、后缀剔除、链接不跟随与并发分批。 | — |
| `src/features/cleanup/AuditLogDialog.tsx` | 加载和刷新删除审计记录，展示格式化结果（含"大小"列），清空前就地二次确认。 | — |
| `src/features/cleanup/auditFormat.ts` | 将记录按时间倒序转为表格行，定义读取上限、结果文案、删除方式与大小格式。 | [审计格式](../../src/features/cleanup/auditFormat.test.ts) |
| `src/features/cleanup/auditFormat.test.ts` | 测试结果标签、时间、删除方式、大小、排序与行生成。 | — |
| `electron/shared/audit-ipc.ts` | 定义删除审计数据和读取、清空通道。 | — |
| `electron/ipc/audit.ts` | 将审计读取、清空请求转到用户数据目录下的日志服务。 | — |
| `electron/services/auditLog.ts` | 串行追加、读取和清空 JSON Lines，按年龄及条数裁剪。 | [审计存储](../../electron/services/__tests__/auditLog.test.ts) |
| `electron/services/__tests__/auditLog.test.ts` | 在隔离目录测试日志写入、裁剪、读取和清空。 | — |
<!-- feature-map:ownership:end -->
