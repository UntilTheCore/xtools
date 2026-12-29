# 设置、权限与主题

[设置契约](../../electron/shared/settings-ipc.ts)定义字段和默认值，[持久化服务](../../electron/services/settings.ts)负责读取、回退和写入。[主题状态](../../src/app/theme.ts)同时服务外观设置和整个渲染层。[权限 IPC](../../electron/ipc/app.ts)暴露应用与权限信息；平台权限判断和授权入口在[提权服务](../../electron/services/elevation.ts)。

清理专用面板见[文件清理](cleanup.md)，关机设置面板见[系统工具](system-tools.md)。

<!-- feature-map:ownership:start -->
| 路径 | 主要职责 | 关联测试 |
| --- | --- | --- |
| `src/features/settings/SettingsPage.tsx` | 组织外观及权限两个设置分区。 | — |
| `src/features/settings/AppearanceSection.tsx` | 展示主题模式选择，写入主题状态。 | — |
| `src/features/settings/PrivilegeSection.tsx` | 展示系统权限状态和 Windows 管理员重启入口。 | — |
| `src/features/settings/SettingsSection.tsx` | 设置分区的标题、说明和操作布局（统一行高与分割线）。 | — |
| `src/features/settings/StatusGlyphs.tsx` | 设置与状态栏使用的权限及状态小图标。 | — |
| `src/features/settings/motionTokens.ts` | 列表和设置弹窗共用的动效时长与样式。 | — |
| `src/features/settings/settingsLogic.ts` | 清理阈值校验、常用路径名和跳过组合编辑规则。 | [设置输入规则](../../src/features/settings/settingsLogic.test.ts) |
| `src/features/settings/settingsLogic.test.ts` | 测试阈值、目录名、后缀和跳过组合输入。 | — |
| `src/app/theme.ts` | 维护共享主题状态，处理系统主题变化和持久化。 | — |
| `electron/shared/settings-ipc.ts` | 定义用户设置、默认值和读写通道；含上次执行的目录名集合 `lastDirNames`。 | — |
| `electron/ipc/settings.ts` | 提供设置读取和更新入口。 | — |
| `electron/services/settings.ts` | 从用户数据目录读写设置，缺失或损坏时回退，并通过临时文件替换写入。 | — |
| `electron/shared/app-ipc.ts` | 应用版本、平台、权限和重启操作契约。 | — |
| `electron/ipc/app.ts` | 桥接应用信息读取、提权状态和管理员重启。 | — |
| `electron/services/elevation.ts` | 判断平台权限，连接 Windows 重启提权和 macOS 系统授权。 | — |
<!-- feature-map:ownership:end -->
