import { app, BrowserWindow, ipcMain, shell, type WebContents } from 'electron'
import {
  cancelShutdown,
  dismissFailureNotice,
  getShutdownState,
  onShutdownStateChange,
  scheduleShutdown,
  startImmediateShutdown,
} from '../services/shutdownScheduler'
import {
  hasShutdownFailureLog,
  pruneShutdownFailureLog,
  shutdownFailureLogPath,
} from '../services/shutdownFailureLog'
import {
  SHUTDOWN_CHANNELS,
  type OpenFailureLogResult,
  type ShutdownImmediateRequest,
  type ShutdownScheduleRequest,
} from '../shared/shutdown-ipc'

/** 已挂载并订阅 openCancelDialog 的渲染进程 */
const readyRenderers = new Set<number>()
const trackedSenders = new WeakSet<WebContents>()
/** 渲染进程尚未就绪时暂存请求，就绪后补发 */
let pendingOpenCancelDialog = false

/**
 * 请求渲染进程打开"取消定时关机"确认弹窗。
 * 主窗口已就绪则立即发送事件；仍在加载时挂起，等渲染进程调用 rendererReady 后补发。
 */
export function requestOpenCancelDialog(): void {
  const window = BrowserWindow.getAllWindows().find((item) => !item.isDestroyed())
  const sender = window?.webContents
  if (!sender || !readyRenderers.has(sender.id)) {
    pendingOpenCancelDialog = true
    return
  }
  sender.send(SHUTDOWN_CHANNELS.openCancelDialog)
}

function revealFailureLog(logPath: string): OpenFailureLogResult {
  try {
    shell.showItemInFolder(logPath)
    return { status: 'revealed' }
  } catch {
    return { status: 'failed' }
  }
}

async function openFailureLog(): Promise<OpenFailureLogResult> {
  let logPath: string
  try {
    logPath = shutdownFailureLogPath(app.getPath('userData'))
  } catch {
    return { status: 'failed' }
  }

  try {
    await pruneShutdownFailureLog(logPath)
    if (!(await hasShutdownFailureLog(logPath))) return { status: 'empty' }
  } catch {
    return revealFailureLog(logPath)
  }

  try {
    const error = await shell.openPath(logPath)
    if (!error) return { status: 'opened' }
  } catch {
    // 打开失败时退回文件管理器定位
  }
  return revealFailureLog(logPath)
}

export function registerShutdownIpc(): void {
  ipcMain.handle(SHUTDOWN_CHANNELS.get, () => getShutdownState())

  ipcMain.handle(SHUTDOWN_CHANNELS.schedule, (_event, request: ShutdownScheduleRequest) =>
    scheduleShutdown(request),
  )

  ipcMain.handle(SHUTDOWN_CHANNELS.cancel, () => cancelShutdown())

  ipcMain.handle(
    SHUTDOWN_CHANNELS.startImmediate,
    (_event, request: ShutdownImmediateRequest) => startImmediateShutdown(request),
  )

  ipcMain.handle(SHUTDOWN_CHANNELS.openFailureLog, () => openFailureLog())

  ipcMain.handle(
    SHUTDOWN_CHANNELS.dismissFailureNotice,
    (_event, payload: number | { id?: number }) => {
      const id = typeof payload === 'number' ? payload : payload?.id
      if (typeof id !== 'number' || !Number.isInteger(id)) {
        throw new Error('失败提示编号无效')
      }
      return dismissFailureNotice(id)
    },
  )

  ipcMain.handle(SHUTDOWN_CHANNELS.rendererReady, (event) => {
    const sender = event.sender
    const id = sender.id
    if (!trackedSenders.has(sender)) {
      trackedSenders.add(sender)
      // 页面刷新 / 重新加载期间先视为未就绪，避免请求发在监听器挂载前
      sender.on('did-start-loading', () => readyRenderers.delete(id))
      sender.once('destroyed', () => readyRenderers.delete(id))
    }
    readyRenderers.add(id)
    if (pendingOpenCancelDialog) {
      pendingOpenCancelDialog = false
      sender.send(SHUTDOWN_CHANNELS.openCancelDialog)
    }
    return null
  })

  onShutdownStateChange((state) => {
    for (const window of BrowserWindow.getAllWindows()) {
      if (!window.isDestroyed()) window.webContents.send(SHUTDOWN_CHANNELS.state, state)
    }
  })
}
