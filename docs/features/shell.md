# 应用外壳与通信

新页面从[导航状态](../../src/app/nav.ts)和[工作区分配](../../src/app/Workspace.tsx)接入；窗口、托盘和应用退出由[主进程入口](../../electron/main.ts)处理（退出保护同时覆盖待定时关机与进行中的文件删除，删除退出确认归[文件清理](cleanup.md)）。跨进程调用由[渲染包装](../../src/lib/ipc.ts)经[预加载桥](../../electron/preload.ts)到达[主进程注册点](../../electron/ipc/index.ts)，通道契约由对应功能分表维护。

<!-- feature-map:ownership:start -->
| 路径 | 主要职责 | 关联测试 |
| --- | --- | --- |
| `src/main.tsx` | 挂载 React 根组件和全局样式。 | — |
| `src/App.tsx` | 启动应用主题同步并进入应用外壳。 | — |
| `src/app/AppShell.tsx` | 组合侧栏、工作区、状态栏，接收托盘发来的取消关机请求与主进程发来的删除退出确认请求（切到清理页并转交）。 | — |
| `src/app/Sidebar.tsx` | 应用标识与导航项切换，标出当前选择；窄视口收起为图标栏。 | — |
| `src/app/Workspace.tsx` | 将当前导航项映射到对应功能页，统一居中最大宽度与页边距。 | — |
| `src/app/StatusBar.tsx` | 显示平台、版本及当前权限状态（含权限图标）。 | — |
| `src/app/nav.ts` | 定义四个导航项、当前活动项和导航状态订阅。 | [导航状态](../../src/app/nav.test.ts) |
| `src/app/nav.test.ts` | 验证导航状态及订阅通知。 | — |
| `src/components/ui/` | 跨页面复用的输入、按钮、弹窗、提示和布局原语；`section.tsx` 提供各页面共用的分区外壳（标题行 + 可折叠正文）。 | — |
| `src/components/icons/index.tsx` | 应用标志、页面及通用动作图标。 | — |
| `src/index.css` | 引入 Tailwind 和样式变量，定义全局样式与工具样式。 | — |
| `src/styles/tokens.css` | 应用明暗主题颜色、布局、动效等样式变量。 | — |
| `src/lib/format.ts` | 共用字节体积和数量格式。 | [数值格式](../../src/lib/format.test.ts) |
| `src/lib/format.test.ts` | 验证字节和数量格式边界。 | — |
| `src/lib/utils.ts` | 汇总和合并组件样式类名。 | — |
| `src/lib/ipc.ts` | 包装渲染进程调用、事件订阅和拖拽文件路径。 | — |
| `electron/main.ts` | 启动单实例、窗口和托盘；处理退出保护（删除进行中拦截退出并恢复窗口、待定时关机确认）与系统主题联动。 | — |
| `electron/preload.ts` | 向渲染进程提供受限桥：调用、订阅、文件路径、版本和平台。 | — |
| `electron/ipc/index.ts` | 集中注册各功能的主进程通道。 | — |
| `electron/shared/dialog-ipc.ts` | 本地路径选择通道及返回契约。 | — |
| `electron/ipc/dialog.ts` | 打开原生选择对话框并返回所选路径。 | — |
<!-- feature-map:ownership:end -->
