import { app, BrowserWindow, dialog, Menu, nativeImage, nativeTheme, powerMonitor, Tray } from 'electron'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { registerAllIpc } from './ipc'
import { configureCleanupQuitGuard, handleCleanupBeforeQuit } from './ipc/cleanup'
import { requestOpenCancelDialog } from './ipc/shutdown'
import { getSettings } from './services/settings'
import {
  cancelShutdown,
  getShutdownState,
  hasPendingShutdown,
  initShutdownScheduler,
  onShutdownStateChange,
} from './services/shutdownScheduler'
import { formatRemainingText } from './shared/shutdown-format'

let mainWindow: BrowserWindow | null = null
let tray: Tray | null = null
/** 托盘菜单里"取消定时关机"的剩余时间刷新定时器 */
let trayMenuTimer: ReturnType<typeof setInterval> | null = null
/** 仅在用户明确退出（托盘菜单 / app.quit）时为 true，此时关闭窗口才真正销毁窗口。 */
let isQuitting = false
/** 系统正在关机 / 重启（含 xtools 触发的关机），此时不弹退出确认，避免阻塞系统关机流程。 */
let systemShuttingDown = false

// ── 图标 ──────────────────────────────────────────────────────────
/**
 * 解析 resources/icons 下的图标：打包后位于 process.resourcesPath/icons，
 * 开发时位于工程内 resources/icons。两处都尝试（按打包 / 开发顺序优先），
 * 文件缺失时返回 null（调用方回退为无图标）。
 */
function resolveIconPath(name: string): string | null {
  const packaged = join(process.resourcesPath, 'icons', name)
  const dev = join(app.getAppPath(), 'resources', 'icons', name)
  const candidates = app.isPackaged ? [packaged, dev] : [dev, packaged]
  return candidates.find((file) => existsSync(file)) ?? null
}

// ── 窗口背景（与主题保持一致，避免显示前闪烁） ─────────────────────
function windowBackgroundColor(): string {
  const mode = getSettings().theme
  const dark = mode === 'system' ? nativeTheme.shouldUseDarkColors : mode === 'dark'
  // 与 src/styles/tokens.css 中的 --xt-bg 保持一致
  return dark ? '#0f1113' : '#f4f5f6'
}

// ── 窗口 ──────────────────────────────────────────────────────────
export function getMainWindow(): BrowserWindow | null {
  return mainWindow
}

export function createWindow(): BrowserWindow {
  const windowIcon = process.platform === 'win32' ? resolveIconPath('icon.ico') : null
  const window = new BrowserWindow({
    width: 1080,
    height: 720,
    minWidth: 900,
    minHeight: 560,
    show: false,
    title: 'xtools',
    backgroundColor: windowBackgroundColor(),
    ...(windowIcon ? { icon: windowIcon } : {}),
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      additionalArguments: [`--xtools-app-version=${app.getVersion()}`],
    },
  })

  const devServerUrl = process.env.VITE_DEV_SERVER_URL
  if (devServerUrl) {
    void window.loadURL(devServerUrl)
  } else {
    void window.loadFile(join(__dirname, '../dist/index.html'))
  }

  window.once('ready-to-show', () => window.show())
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  // 关闭窗口 = 隐藏到托盘；仅在真正退出时放行
  window.on('close', (event) => {
    if (isQuitting || !tray) return
    event.preventDefault()
    window.hide()
  })
  window.on('closed', () => {
    if (mainWindow === window) mainWindow = null
  })

  mainWindow = window
  return window
}

/** 显示并聚焦主窗口（最小化时先恢复；窗口已销毁时重建）。 */
function showMainWindow(): void {
  const window = mainWindow
  if (!window || window.isDestroyed()) {
    createWindow()
    return
  }
  if (window.isMinimized()) window.restore()
  window.show()
  window.focus()
}

// ── 系统托盘 ──────────────────────────────────────────────────────
/**
 * 重建托盘菜单：有进行中的定时关机时插入"取消"项，并每 30 秒刷新剩余时间；
 * 没有任务时停掉刷新定时器。
 */
function refreshTrayMenu(): void {
  if (!tray) return
  const { task, executing } = getShutdownState()
  const template: Electron.MenuItemConstructorOptions[] = [
    { label: '打开 xtools', click: () => showMainWindow() },
  ]

  if (task && executing) {
    template.push({ label: '正在执行优雅关机…', enabled: false })
  } else if (task) {
    template.push({
      label: `取消定时关机（剩余 ${formatRemainingText(task.scheduledAt - Date.now())}）`,
      click: () => {
        if (!hasPendingShutdown()) return
        // 打开并聚焦应用，再由渲染进程展示与应用内一致的取消确认弹窗
        showMainWindow()
        requestOpenCancelDialog()
      },
    })
  }

  template.push({ label: '退出 xtools', click: () => app.quit() })

  tray.setContextMenu(Menu.buildFromTemplate(template))
  tray.setToolTip(task ? 'xtools · 定时关机已安排' : 'xtools')
  syncTrayMenuTimer(task !== null)
}

function syncTrayMenuTimer(active: boolean): void {
  if (!active) {
    if (trayMenuTimer !== null) clearInterval(trayMenuTimer)
    trayMenuTimer = null
    return
  }
  if (trayMenuTimer === null) {
    trayMenuTimer = setInterval(() => refreshTrayMenu(), 30_000)
  }
}

function createTray(): void {
  const iconName = process.platform === 'darwin' ? 'trayTemplate.png' : 'tray.ico'
  const iconPath = resolveIconPath(iconName)
  if (!iconPath) {
    console.warn(`[xtools] 未找到托盘图标 ${iconName}，跳过托盘创建`)
    return
  }

  const image = nativeImage.createFromPath(iconPath)
  // macOS 托盘图标必须是单色 template 图标
  if (process.platform === 'darwin') image.setTemplateImage(true)

  try {
    tray = new Tray(image)
  } catch (error) {
    console.warn('[xtools] 托盘创建失败，关闭窗口将直接退出：', error)
    tray = null
    return
  }

  tray.setToolTip('xtools')
  refreshTrayMenu()
  onShutdownStateChange(() => refreshTrayMenu())
  // Windows：左键点击托盘图标直接打开窗口
  if (process.platform !== 'darwin') tray.on('click', () => showMainWindow())
}

/** macOS 开发模式下 Dock 图标取自 resources/icons（打包后由应用包提供）。 */
function applyDockIcon(): void {
  if (process.platform !== 'darwin' || !app.dock) return
  const iconPath = resolveIconPath('icon.icns')
  if (iconPath) app.dock.setIcon(nativeImage.createFromPath(iconPath))
}

/**
 * 定时关机由应用内计时，退出即取消，所以有任务时退出前必须确认。
 * 例外：系统关机 / 重启进行中直接放行；优雅关机与最终关机命令执行期间不允许退出。
 */
function confirmQuitWithPendingShutdown(): boolean {
  if (systemShuttingDown) return true
  if (!hasPendingShutdown()) return true

  if (getShutdownState().executing) {
    dialog.showMessageBoxSync({
      type: 'info',
      title: '退出 xtools',
      message: '定时关机正在执行，暂时无法退出。',
      detail: '请等待优雅关机动作与关机指令完成。',
      buttons: ['知道了'],
      defaultId: 0,
      cancelId: 0,
    })
    return false
  }

  const choice = dialog.showMessageBoxSync({
    type: 'warning',
    title: '退出 xtools',
    message: '退出后将取消已安排的定时关机。',
    detail: '定时关机由 xtools 在应用内计时，应用退出后不再执行。',
    buttons: ['取消退出', '退出并取消定时关机'],
    defaultId: 0,
    cancelId: 0,
  })
  if (choice !== 1) return false

  void cancelShutdown().catch((error: unknown) => {
    console.error('[xtools] 退出前取消定时关机失败：', error)
  })
  return true
}

/** 退出确认的原生兜底：渲染进程未响应或窗口不可用时使用。 */
function nativeQuitConfirmDuringDelete(): boolean {
  const choice = dialog.showMessageBoxSync({
    type: 'warning',
    title: '退出 xtools',
    message: '正在删除文件，退出将取消本次删除。',
    detail: '已删除的内容不会回滚。',
    buttons: ['取消退出', '继续退出'],
    defaultId: 0,
    cancelId: 0,
  })
  return choice === 1
}

/** 注入删除退出保护所需的窗口与退出逻辑。 */
function configureCleanupQuit(): void {
  configureCleanupQuitGuard({
    showWindow: () => showMainWindow(),
    nativeConfirm: () => nativeQuitConfirmDuringDelete(),
    proceedQuit: () => app.quit(),
  })
}

// ── 应用生命周期 ──────────────────────────────────────────────────
if (!app.requestSingleInstanceLock()) {
  // 已有实例在运行：立即退出，由既有实例的 second-instance 事件聚焦窗口
  app.quit()
} else {
  configureCleanupQuit()
  app.on('second-instance', () => showMainWindow())
  app.on('before-quit', (event) => {
    if (isQuitting) return
    if (systemShuttingDown) {
      isQuitting = true
      return
    }
    // 删除进行中：恢复窗口并在应用内确认退出；确认后取消删除并等待收尾再退出
    if (handleCleanupBeforeQuit()) {
      event.preventDefault()
      return
    }
    if (!confirmQuitWithPendingShutdown()) {
      event.preventDefault()
      return
    }
    isQuitting = true
  })
  // macOS：点击 Dock 图标显示窗口
  app.on('activate', () => showMainWindow())

  app.whenReady().then(() => {
    // Windows：系统即将关机 / 重启时放行退出流程（不调用 preventDefault，不阻止系统关机）
    powerMonitor.on('shutdown', () => {
      systemShuttingDown = true
    })
    // Windows / Linux：移除 Electron 默认应用菜单（File/Edit/View/Window）；
    // macOS 保留系统菜单，否则会丢失 Cmd+Q、复制粘贴等标准快捷键。
    if (process.platform !== 'darwin') Menu.setApplicationMenu(null)
    initShutdownScheduler()
    registerAllIpc()
    createWindow()
    createTray()
    applyDockIcon()

    nativeTheme.on('updated', () => {
      const color = windowBackgroundColor()
      for (const window of BrowserWindow.getAllWindows()) window.setBackgroundColor(color)
    })
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
}
