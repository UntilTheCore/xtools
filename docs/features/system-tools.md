# 系统工具与关机

反馈或定时交互从[关机卡片](../../src/features/system-tools/ShutdownCard.tsx)和[纯逻辑](../../src/features/system-tools/shutdownLogic.ts)进入。[关机 IPC](../../electron/ipc/shutdown.ts)连接调度状态、通知、取消和打开日志。[调度核心](../../electron/services/shutdownSchedulerCore.ts)定义何时执行、何时重试和何时发失败通知；[失败日志](../../electron/services/shutdownFailureLog.ts)负责落盘与保留。两种反馈不同：调度失败由主进程提供状态通知，打开日志没有内容或失败则由界面展示相应反馈。

托盘与退出流程见[应用外壳](shell.md)，任务和面板偏好保存见[设置分表](settings.md)。

<!-- feature-map:ownership:start -->
| 路径 | 主要职责 | 关联测试 |
| --- | --- | --- |
| `src/features/system-tools/SystemToolsPage.tsx` | 系统工具入口，按设置决定关机面板的初始展开状态，并在页头显示当前默认展开方式与设置入口。 | — |
| `src/features/system-tools/ToolPanel.tsx` | 提供可展开的系统功能面板及动效。 | — |
| `src/features/system-tools/SystemToolsSettingsDialog.tsx` | 选择并保存系统工具面板默认展开规则。 | — |
| `src/features/system-tools/panelExpand.ts` | 规范化展开设置并生成初始面板状态。 | [展开规则](../../src/features/system-tools/panelExpand.test.ts) |
| `src/features/system-tools/panelExpand.test.ts` | 测试展开模式的合法值和面板默认状态。 | — |
| `src/features/system-tools/ShutdownCard.tsx` | 发起安排、延期、取消、立即执行，显示倒计时与任务摘要，显示失败提示并提供失败日志入口。 | — |
| `src/features/system-tools/shutdownLogic.ts` | 计算选定时刻、预设与展示；定义失败通知和打开日志反馈文案。 | [时间和反馈](../../src/features/system-tools/shutdownLogic.test.ts) |
| `src/features/system-tools/shutdownLogic.test.ts` | 测试时间边界、失败文案、日志反馈和立即执行请求。 | — |
| `src/features/system-tools/ShutdownConfirmDialog.tsx` | 二次确认预定关机，呈现计划时刻和剩余时间。 | — |
| `src/features/system-tools/CancelShutdownDialog.tsx` | 二次确认取消已有的关机任务。 | — |
| `src/features/system-tools/ImmediateShutdownDialog.tsx` | 二次确认立即执行；本次强制选项不写入设置。 | — |
| `src/features/system-tools/cancelDialogRequest.ts` | 缓存托盘发起的取消弹窗请求，由关机卡片消费。 | — |
| `src/features/system-tools/GracefulProgramsDialog.tsx` | 展示预设程序，提供平台筛选与逐项启用。 | — |
| `src/features/system-tools/gracefulLogic.ts` | 筛选平台和启用项，汇总优雅关机选项并构造展示文案。 | [优雅关机展示规则](../../src/features/system-tools/gracefulLogic.test.ts) |
| `src/features/system-tools/gracefulLogic.test.ts` | 测试列表筛选、可用程序、执行摘要及启用文案。 | — |
| `electron/shared/shutdown-ipc.ts` | 定义关机请求、调度状态、失败通知和日志反馈契约。 | — |
| `electron/ipc/shutdown.ts` | 注册调度、取消、执行、通知和日志通道；向已就绪渲染进程同步状态。 | [关机通道与打开日志](../../electron/ipc/__tests__/shutdown.test.ts) |
| `electron/ipc/__tests__/shutdown.test.ts` | 用替身验证打开失败日志、无有效记录和打开失败时定位文件的回退。 | — |
| `electron/services/shutdownScheduler.ts` | 将平台命令、设置持久化、日志和优雅准备注入调度核心。 | — |
| `electron/services/shutdownSchedulerCore.ts` | 调度状态机：安排、恢复、取消、立即执行、锁屏重试及终止失败通知。 | [调度状态机](../../electron/services/__tests__/shutdownScheduler.test.ts) |
| `electron/services/__tests__/shutdownScheduler.test.ts` | 用注入的定时器和命令替身验证调度、失败和持续状态。 | — |
| `electron/services/shutdownFailureLog.ts` | 规范化错误文本并读写 JSON Lines，按期限及容量保留记录。 | [失败日志](../../electron/services/__tests__/shutdownFailureLog.test.ts) |
| `electron/services/__tests__/shutdownFailureLog.test.ts` | 验证失败记录的输入、追加、读取、裁剪和文件边界。 | — |
| `electron/shared/shutdown-command.ts` | 生成 Windows 关机参数并判定锁屏时是否重试强制关机。 | [Windows 参数与重试](../../electron/shared/shutdown-command.test.ts) |
| `electron/shared/shutdown-command.test.ts` | 测试 Windows 参数、锁屏错误和重试限制。 | — |
| `electron/shared/shutdown-format.ts` | 格式化卡片精确倒计时和托盘粗粒度剩余时长。 | [时间格式](../../src/features/system-tools/shutdownLogic.test.ts) |
| `electron/shared/graceful-ipc.ts` | 定义预设程序标识、平台、启用状态及读取更新通道。 | — |
| `electron/ipc/graceful.ts` | 装配优雅关机设置、程序检测与图标，处理设置更新。 | — |
| `electron/services/gracefulShutdown.ts` | 选择当前平台要执行的预设程序、保存配置并汇总优雅动作失败。 | — |
| `electron/services/vmware.ts` | 检测 VMware Workstation，列出运行的虚拟机并协调挂起结果。 | [VMware 行为](../../electron/services/__tests__/vmware.test.ts) |
| `electron/services/__tests__/vmware.test.ts` | 用注入依赖测试安装检测、运行列表、挂起与失败处理。 | — |
<!-- feature-map:ownership:end -->
