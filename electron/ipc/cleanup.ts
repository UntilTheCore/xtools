import { app, ipcMain, shell, type WebContents } from 'electron'
import { randomUUID } from 'node:crypto'
import { lstat } from 'node:fs/promises'
import { isAbsolute } from 'node:path'
import { appendAudit, auditLogPath } from '../services/auditLog'
import { deleteTarget, describeFsError } from '../services/deleter'
import { getElevationState } from '../services/elevation'
import { scanPaths } from '../services/scanner'
import { getSettings } from '../services/settings'
import { statTarget } from '../services/stat'
import type { AuditEntry, AuditResult } from '../shared/audit-ipc'
import {
  CLEANUP_CHANNELS,
  type CleanupCancelRequest,
  type CleanupDeleteProgressEvent,
  type CleanupDeleteRequest,
  type CleanupDeleteResult,
  type CleanupItemResult,
  type CleanupProgressEvent,
  type CleanupQuitConfirmReply,
  type CleanupQuitConfirmRequest,
  type CleanupScanRequest,
  type CleanupScanResult,
  type CleanupTargetStat,
} from '../shared/cleanup-ipc'
import {
  computeTargetPercent,
  createQuitGuard,
  defaultWaitForCancel,
  type QuitGuard,
  type QuitGuardActive,
} from './quitGuardCore'

const PROGRESS_INTERVAL_MS = 100

interface TaskState {
  canceled: boolean
}

/** 正在运行的扫描 / 删除任务，用于取消 */
const runningTasks = new Map<string, TaskState>()

/** 进行中的删除任务：退出确认需要读取进度并取消它 */
interface ActiveDelete {
  taskId: string
  task: TaskState
  totalTargets: number
  finishedTargets: number
  /** 删除循环的收尾 Promise（删除函数 return 之前 resolve） */
  done: Promise<void>
  /** 向渲染进程发送退出确认请求 */
  sendQuitConfirm: (request: CleanupQuitConfirmRequest) => void
}

let activeDelete: ActiveDelete | null = null

let quitGuard: QuitGuard = createQuitGuard({
  getActive: () => activeDeleteAsGuard(),
  showWindow: () => {},
  nativeConfirm: () => false,
  proceedQuit: () => {
    app.quit()
  },
  startTimer: (callback, ms) => setTimeout(callback, ms),
  clearTimer: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
  waitForCancel: defaultWaitForCancel,
})

function activeDeleteAsGuard(): QuitGuardActive | null {
  const active = activeDelete
  if (!active) return null
  return {
    taskId: active.taskId,
    done: active.done,
    cancel: () => {
      active.task.canceled = true
    },
    sendQuitConfirm: (progress) => {
      active.sendQuitConfirm(progress)
    },
    getProgress: () => ({
      totalTargets: active.totalTargets,
      finishedTargets: active.finishedTargets,
      percent: computeTargetPercent(active.finishedTargets, active.totalTargets),
    }),
  }
}

/** 主进程退出保护：由 main.ts 的 before-quit 调用 */
export function handleCleanupBeforeQuit(): boolean {
  return quitGuard.request()
}

/** 由 main.ts 注入窗口恢复与退出放行逻辑（避免 ipc 模块依赖窗口单例） */
export function configureCleanupQuitGuard(deps: {
  showWindow: () => void
  proceedQuit: () => void
  nativeConfirm: () => boolean
}): void {
  quitGuard = createQuitGuard({
    getActive: () => activeDeleteAsGuard(),
    showWindow: deps.showWindow,
    nativeConfirm: deps.nativeConfirm,
    proceedQuit: deps.proceedQuit,
    startTimer: (callback, ms) => setTimeout(callback, ms),
    clearTimer: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
    waitForCancel: defaultWaitForCancel,
  })
}

function codeOf(error: unknown): string | undefined {
  return (error as NodeJS.ErrnoException | undefined)?.code
}

function validatePaths(value: unknown, label: string): string[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error(`[xtools] ${label} 必须是非空字符串数组`)
  }
  return value.map((item) => {
    if (typeof item !== 'string' || item.trim().length === 0) {
      throw new Error(`[xtools] ${label} 含有空路径`)
    }
    if (item.includes('\0')) {
      throw new Error(`[xtools] ${label} 含有非法字符：${item}`)
    }
    if (!isAbsolute(item)) {
      throw new Error(`[xtools] ${label} 必须是绝对路径：${item}`)
    }
    return item
  })
}

function normalizeTaskId(value: unknown): string {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : randomUUID()
}

/** 目录名过滤集合：去空白、去重（不区分大小写）；为空数组时回退到旧的 dirName 单值字段。 */
function normalizeDirNames(value: unknown, fallback: unknown): string[] {
  const source =
    Array.isArray(value) && value.length > 0
      ? value
      : typeof fallback === 'string' && fallback.trim().length > 0
        ? [fallback]
        : []
  const seen = new Set<string>()
  const names: string[] = []
  for (const item of source) {
    if (typeof item !== 'string') continue
    const name = item.trim()
    if (name.length === 0) continue
    const key = name.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    names.push(name)
  }
  return names
}

/** 过滤目录名：去空白、拒绝分隔符、按不区分大小写去重。 */
function normalizeExcludeDirNames(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  const names: string[] = []
  for (const item of value) {
    if (typeof item !== 'string') continue
    const name = item.trim()
    if (name.length === 0 || /[\\/]/.test(name)) continue
    const key = name.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    names.push(name)
  }
  return names
}

function normalizeSkipExts(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is string => typeof item === 'string')
}

/** 目标统计（回收站模式来自扫描结果）；非法或缺省返回 null。 */
function normalizeTargetStats(value: unknown): (CleanupTargetStat | null)[] {
  if (!Array.isArray(value)) return []
  return value.map((item) => {
    if (typeof item !== 'object' || item === null) return null
    const stat = item as CleanupTargetStat
    const fileCount = typeof stat.fileCount === 'number' && stat.fileCount > 0 ? stat.fileCount : 0
    const totalBytes = typeof stat.totalBytes === 'number' && stat.totalBytes > 0 ? stat.totalBytes : 0
    return { fileCount, totalBytes }
  })
}

/** 进度事件节流（约 100ms），并保证最后一次进度一定送达 */
function createProgressEmitter(target: WebContents) {
  let lastEmit = 0
  let pending: CleanupProgressEvent | null = null

  const deliver = (event: CleanupProgressEvent): void => {
    pending = null
    lastEmit = Date.now()
    if (!target.isDestroyed()) {
      target.send(CLEANUP_CHANNELS.progress, event)
    }
  }

  return {
    emit(event: CleanupProgressEvent): void {
      if (Date.now() - lastEmit >= PROGRESS_INTERVAL_MS) {
        deliver(event)
        return
      }
      pending = event
    },
    flush(): void {
      if (pending) deliver(pending)
    },
  }
}

function flagTask(taskId: unknown): boolean {
  if (typeof taskId !== 'string') return false
  const task = runningTasks.get(taskId)
  if (!task) return false
  task.canceled = true
  return true
}

function emptyItem(path: string, status: CleanupItemResult['status']): CleanupItemResult {
  return {
    path,
    status,
    deletedFiles: 0,
    skippedFiles: 0,
    failedFiles: 0,
    freedBytes: 0,
    errors: [],
  }
}

interface TrashResult {
  item: CleanupItemResult
  /** 移入回收站前统计到的文件数（路径不存在时为 0） */
  stat: CleanupTargetStat
}

/**
 * 回收站模式：整项移入回收站，不应用跳过后缀。
 *
 * 大小与文件数用 `knownStat`（扫描结果或上一次统计）填入，避免再遍历；
 * 没有统计（过滤模式命中目录）时在移入前补一次遍历。
 */
async function trashTarget(
  target: string,
  knownStat: CleanupTargetStat | null,
  signal: TaskState,
): Promise<TrashResult> {
  let stat: CleanupTargetStat = knownStat ?? { fileCount: 0, totalBytes: 0 }

  try {
    await lstat(target)
  } catch (error) {
    // 路径已不存在：与永久删除保持一致的幂等语义
    if (codeOf(error) === 'ENOENT') {
      return { item: emptyItem(target, 'done'), stat: { fileCount: 0, totalBytes: 0 } }
    }
  }

  if (!knownStat || (knownStat.fileCount === 0 && knownStat.totalBytes === 0)) {
    // 过滤模式下命中目录没有内部统计：移入前补一次遍历（只发生在这一窄场景）
    const measured = await statTarget(target)
    stat = { fileCount: measured.fileCount, totalBytes: measured.totalBytes }
  }

  if (signal.canceled) {
    return { item: emptyItem(target, 'cancelled'), stat }
  }

  try {
    await shell.trashItem(target)
    const item = emptyItem(target, 'done')
    item.deletedFiles = stat.fileCount
    item.freedBytes = stat.totalBytes
    return { item, stat }
  } catch (error) {
    const item = emptyItem(target, 'failed')
    item.errors.push(describeFsError(error, target))
    return { item, stat }
  }
}

function toAuditResult(status: CleanupItemResult['status']): AuditResult {
  switch (status) {
    case 'partial':
      return 'partial'
    case 'failed':
      return 'failed'
    case 'cancelled':
      return 'cancelled'
    default:
      return 'success'
  }
}

async function writeAudit(
  target: string,
  item: CleanupItemResult,
  permanent: boolean,
): Promise<void> {
  const entry: AuditEntry = {
    ts: new Date().toISOString(),
    type: 'delete',
    target,
    result: toAuditResult(item.status),
    permanent,
    detail: {
      deleted: item.deletedFiles,
      skipped: item.skippedFiles,
      failed: item.failedFiles,
      freedBytes: item.freedBytes,
    },
  }
  if (item.errors.length > 0) {
    entry.reason = item.errors[0]
  } else if (item.status === 'skipped') {
    entry.reason = '全部文件命中跳过后缀，未删除任何文件'
  }

  try {
    await appendAudit(auditLogPath(app.getPath('userData')), entry)
  } catch (error) {
    // 审计写入失败不应影响本次执行结果
    console.error('[xtools] 写入审计日志失败：', error)
  }
}

function hasPermissionError(items: CleanupItemResult[]): boolean {
  return items.some((item) => item.errors.some((message) => /^(EACCES|EPERM)\b/.test(message)))
}

export function registerCleanupIpc(): void {
  ipcMain.handle(
    CLEANUP_CHANNELS.scan,
    async (event, request: CleanupScanRequest): Promise<CleanupScanResult> => {
      const paths = validatePaths(request?.paths, 'paths')
      const dirNames = normalizeDirNames(request?.dirNames, request?.dirName)
      const excludeDirNames = normalizeExcludeDirNames(request?.excludeDirNames)
      const shallow = request?.shallow === true
      const collectExtensions = request?.collectExtensions !== false
      const taskId = normalizeTaskId(request?.taskId)
      const settings = getSettings()
      const task: TaskState = { canceled: false }
      runningTasks.set(taskId, task)
      const emitter = createProgressEmitter(event.sender)

      try {
        const outcome = await scanPaths(paths, {
          dirNames,
          excludeDirNames,
          shallow,
          maxCount: settings.abnormalMaxCount,
          maxSizeBytes: settings.abnormalMaxSizeGB * 1024 ** 3,
          maxDepth: settings.abnormalMaxDepth,
          collectExtensions,
          signal: task,
          onProgress: (scannedDirs, matched) => {
            emitter.emit({ taskId, phase: 'scan', scannedDirs, matched })
          },
        })
        emitter.flush()
        return { taskId, canceled: task.canceled, ...outcome }
      } finally {
        runningTasks.delete(taskId)
      }
    },
  )

  ipcMain.handle(CLEANUP_CHANNELS.cancelScan, (_event, request: CleanupCancelRequest): boolean =>
    flagTask(request?.taskId),
  )

  ipcMain.handle(
    CLEANUP_CHANNELS.start,
    async (event, request: CleanupDeleteRequest): Promise<CleanupDeleteResult> => {
      const targets = validatePaths(request?.targets, 'targets')
      const permanent = request?.permanent !== false
      const skipExts = normalizeSkipExts(request?.skipExts)
      const taskId = normalizeTaskId(request?.taskId)
      const targetStats = normalizeTargetStats(request?.targetStats)
      const task: TaskState = { canceled: false }
      runningTasks.set(taskId, task)
      const emitter = createProgressEmitter(event.sender)
      const items: CleanupItemResult[] = []
      let finishedTargets = 0
      let resolveDone!: () => void
      const done = new Promise<void>((resolve) => {
        resolveDone = resolve
      })

      const active: ActiveDelete = {
        taskId,
        task,
        totalTargets: targets.length,
        finishedTargets: 0,
        done,
        sendQuitConfirm: (confirmRequest) => {
          if (!event.sender.isDestroyed()) {
            event.sender.send(CLEANUP_CHANNELS.openQuitConfirm, confirmRequest)
          }
        },
      }
      activeDelete = active

      const emitDelete = (
        target: string,
        index: number,
        progress: {
          processed: number
          released: number
          deletedFiles: number
          skippedFiles: number
          failedFiles: number
        },
        itemDone: boolean,
      ): void => {
        const payload: CleanupDeleteProgressEvent = {
          taskId,
          phase: 'delete',
          target,
          index,
          total: targets.length,
          processed: progress.processed,
          releasedBytes: progress.released,
          deletedFiles: progress.deletedFiles,
          skippedFiles: progress.skippedFiles,
          failedFiles: progress.failedFiles,
          percent: computeTargetPercent(finishedTargets + (itemDone ? 1 : 0), targets.length),
          itemDone,
        }
        emitter.emit(payload)
      }

      try {
        for (let index = 0; index < targets.length; index += 1) {
          const target = targets[index] as string
          let item: CleanupItemResult
          if (task.canceled) {
            item = emptyItem(target, 'cancelled')
          } else if (permanent) {
            item = await deleteTarget(target, {
              skipExts,
              signal: task,
              onProgress: (progress) => {
                emitDelete(
                  target,
                  index,
                  {
                    processed: progress.processedFiles,
                    released: progress.freedBytes,
                    deletedFiles: progress.deletedFiles,
                    skippedFiles: progress.skippedFiles,
                    failedFiles: progress.failedFiles,
                  },
                  false,
                )
              },
            })
          } else {
            const trashed = await trashTarget(target, targetStats[index] ?? null, task)
            item = trashed.item
          }

          items.push(item)
          emitDelete(
            target,
            index,
            {
              processed: item.deletedFiles + item.skippedFiles + item.failedFiles,
              released: item.freedBytes,
              deletedFiles: item.deletedFiles,
              skippedFiles: item.skippedFiles,
              failedFiles: item.failedFiles,
            },
            true,
          )
          finishedTargets += 1
          active.finishedTargets = finishedTargets
          emitter.flush()
          await writeAudit(target, item, permanent)
        }
      } finally {
        runningTasks.delete(taskId)
        if (activeDelete === active) activeDelete = null
        resolveDone()
      }

      let needsElevation = false
      if (hasPermissionError(items)) {
        try {
          needsElevation = !(await getElevationState()).elevated
        } catch {
          // 无法判定权限级别时按需要提权处理
          needsElevation = true
        }
      }

      return { taskId, canceled: task.canceled, items, needsElevation }
    },
  )

  ipcMain.handle(CLEANUP_CHANNELS.cancel, (_event, request: CleanupCancelRequest): boolean =>
    flagTask(request?.taskId),
  )

  ipcMain.handle(CLEANUP_CHANNELS.confirmQuit, (_event, reply: CleanupQuitConfirmReply): void => {
    quitGuard.reply(reply)
  })
}
