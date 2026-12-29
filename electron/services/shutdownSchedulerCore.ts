import {
  buildWindowsShutdownArgs,
  shouldRetryShutdownWithForce,
} from '../shared/shutdown-command'
import type {
  ScheduledShutdown,
  ShutdownFailureNotice,
  ShutdownImmediateRequest,
  ShutdownMode,
  ShutdownScheduleRequest,
  ShutdownState,
} from '../shared/shutdown-ipc'
import {
  normalizeFailureReason,
  type ShutdownFailureEntry,
  type ShutdownFailureOrigin,
  type ShutdownFailureStage,
} from './shutdownFailureLog'

export const MAX_TIMER_DELAY_MS = 2_147_483_647
export const MIN_SHUTDOWN_LEAD_MS = 5_000
const WINDOWS_NO_SHUTDOWN_IN_PROGRESS = 1116
const DARWIN_SHUTDOWN_SCRIPT = 'tell application "System Events" to shut down'

type Listener = (state: ShutdownState) => void

interface FailureTracker {
  terminalFailure: boolean
  logWriteFailed: boolean
}

export interface ShutdownCommandResult {
  ok: boolean
  code: number | null
  message: string
}

export interface ShutdownGracefulResult {
  executed: boolean
  failures: string[]
}

export interface ShutdownSchedulerTimer {
  set(callback: () => void, delayMs: number): unknown
  clear(handle: unknown): void
}

export interface ShutdownSchedulerLogger {
  info(...args: unknown[]): void
  warn(...args: unknown[]): void
  error(...args: unknown[]): void
}

export interface ShutdownSchedulerDependencies {
  platform: NodeJS.Platform
  now: () => number
  getTask: () => ScheduledShutdown | null
  setTask: (task: ScheduledShutdown | null) => void
  runGraceful: () => Promise<ShutdownGracefulResult>
  runCommand: (command: string, args: string[]) => Promise<ShutdownCommandResult>
  appendFailure: (entry: ShutdownFailureEntry) => Promise<void>
  timer: ShutdownSchedulerTimer
  startPowerBlocker: () => void
  stopPowerBlocker: () => void
  logger?: ShutdownSchedulerLogger
  isProcessAlive?: () => boolean
}

export interface ShutdownScheduler {
  mode(): ShutdownMode
  getState(): ShutdownState
  hasPendingShutdown(): boolean
  onStateChange(listener: Listener): () => void
  init(): void
  schedule(request: ShutdownScheduleRequest): Promise<ShutdownState>
  cancel(): Promise<ShutdownState>
  startImmediate(request: ShutdownImmediateRequest): Promise<ShutdownState>
  dismissFailureNotice(id: number): ShutdownState
  isExecuting(): boolean
}

const defaultLogger: ShutdownSchedulerLogger = {
  info: (...args) => console.info(...args),
  warn: (...args) => console.warn(...args),
  error: (...args) => console.error(...args),
}

export function shutdownModeForPlatform(platform: NodeJS.Platform): ShutdownMode {
  return platform === 'win32' || platform === 'darwin' ? 'timer' : 'unsupported'
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function sameTask(
  left: ScheduledShutdown | null,
  right: ScheduledShutdown | null,
): boolean {
  if (left === null || right === null) return left === right
  return left.scheduledAt === right.scheduledAt && left.force === right.force
}

function commandFailureReason(result: ShutdownCommandResult, label: string): string {
  const detail = typeof result.message === 'string' ? result.message.trim() : ''
  if (detail) return `${label}：${detail}`
  return result.code === null ? label : `${label}（退出码 ${result.code}）`
}

export function createShutdownScheduler(
  dependencies: ShutdownSchedulerDependencies,
): ShutdownScheduler {
  const mode = shutdownModeForPlatform(dependencies.platform)
  const logger = dependencies.logger ?? defaultLogger
  const isProcessAlive = dependencies.isProcessAlive ?? (() => true)

  const listeners = new Set<Listener>()
  let timer: unknown = null
  let executing = false
  let executionToken = 0
  let failureNotice: ShutdownFailureNotice | null = null
  let failureNoticeSequence = 0

  function safeWarn(...args: unknown[]): void {
    try {
      logger.warn(...args)
    } catch {
      // 日志输出不得改变关机策略
    }
  }

  function safeError(...args: unknown[]): void {
    try {
      logger.error(...args)
    } catch {
      // 日志输出不得改变关机策略
    }
  }

  function safeStopPowerBlocker(): void {
    try {
      dependencies.stopPowerBlocker()
    } catch (error) {
      safeError('[xtools] 停止关机电源锁失败：', error)
    }
  }

  function readTask(): ScheduledShutdown | null {
    const task = dependencies.getTask()
    return task ? { scheduledAt: task.scheduledAt, force: task.force === true } : null
  }

  function getState(): ShutdownState {
    return {
      mode,
      task: readTask(),
      failureNotice: failureNotice ? { ...failureNotice } : null,
      executing,
    }
  }

  function emit(): void {
    let state: ShutdownState
    try {
      state = getState()
    } catch (error) {
      safeError('[xtools] 读取关机状态失败：', error)
      return
    }
    for (const listener of [...listeners]) {
      try {
        listener(state)
      } catch (error) {
        safeError('[xtools] 关机状态监听器执行异常：', error)
      }
    }
  }

  function assertNotExecuting(action: string): void {
    if (executing) throw new Error(`定时关机正在执行，无法${action}`)
  }

  function clearTimer(): void {
    if (timer === null) return
    dependencies.timer.clear(timer)
    timer = null
  }

  function armTimerFor(task: ScheduledShutdown | null = readTask()): void {
    clearTimer()
    if (!task) return
    const delay = Math.min(
      Math.max(task.scheduledAt - dependencies.now(), 0),
      MAX_TIMER_DELAY_MS,
    )
    timer = dependencies.timer.set(() => {
      timer = null
      fireScheduledShutdown()
    }, delay)
  }

  async function recordFailure(
    origin: ShutdownFailureOrigin,
    stage: ShutdownFailureStage,
    code: number | string | null,
    rawReason: string,
  ): Promise<boolean> {
    let reason = rawReason
    let entry: ShutdownFailureEntry
    try {
      reason = normalizeFailureReason(rawReason)
      entry = {
        ts: new Date(dependencies.now()).toISOString(),
        origin,
        stage,
        code,
        reason,
      }
    } catch (error) {
      safeError('[xtools] 关机失败日志格式化失败，已回退输出原因：', reason, '；错误：', error)
      return true
    }

    try {
      await dependencies.appendFailure(entry)
      return false
    } catch (error) {
      safeError(
        '[xtools] 关机失败日志写入失败，已回退输出原因：',
        entry.reason,
        '；写入错误：',
        error,
      )
      return true
    }
  }

  function processStillAlive(): boolean {
    try {
      return isProcessAlive()
    } catch {
      return false
    }
  }

  function setTerminalFailureNotice(logWriteFailed: boolean): void {
    const alive = processStillAlive()
    if (logWriteFailed) {
      failureNotice = {
        id: ++failureNoticeSequence,
        kind: alive ? 'log-write-failed' : 'shutdown-failed',
      }
    } else if (alive) {
      failureNotice = {
        id: ++failureNoticeSequence,
        kind: 'shutdown-failed',
      }
    } else {
      failureNotice = null
    }
  }

  function markLogWriteFailure(tracker: FailureTracker, logWriteFailed: boolean): void {
    if (logWriteFailed) tracker.logWriteFailed = true
  }

  function markTerminalFailure(tracker: FailureTracker, logWriteFailed: boolean): void {
    tracker.terminalFailure = true
    markLogWriteFailure(tracker, logWriteFailed)
  }

  async function runGracefulStage(
    origin: ShutdownFailureOrigin,
    tracker: FailureTracker,
  ): Promise<boolean> {
    let summary: ShutdownGracefulResult
    try {
      summary = await dependencies.runGraceful()
    } catch (error) {
      const reason = `优雅关机执行异常：${describeError(error)}`
      markLogWriteFailure(tracker, await recordFailure(origin, 'graceful', null, reason))
      safeError('[xtools] 优雅关机执行异常：', error)
      return true
    }

    const failures = Array.isArray(summary.failures)
      ? summary.failures.filter((failure) => typeof failure === 'string' && failure.trim())
      : []
    if (failures.length === 0) return false

    for (const failure of failures) {
      markLogWriteFailure(tracker, await recordFailure(origin, 'graceful', null, failure))
      safeWarn(`[xtools] 优雅关机失败：${failure}`)
    }
    return true
  }

  async function runFinalShutdown(
    origin: ShutdownFailureOrigin,
    force: boolean,
    allowForceRetry: boolean,
    tracker: FailureTracker,
  ): Promise<boolean> {
    const command = dependencies.platform === 'win32' ? 'shutdown' : 'osascript'
    const args =
      dependencies.platform === 'win32'
        ? buildWindowsShutdownArgs(force)
        : ['-e', DARWIN_SHUTDOWN_SCRIPT]

    let result: ShutdownCommandResult
    try {
      result = await dependencies.runCommand(command, args)
    } catch (error) {
      markTerminalFailure(
        tracker,
        await recordFailure(
          origin,
          'final-shutdown',
          null,
          `执行关机命令异常：${describeError(error)}`,
        ),
      )
      return false
    }
    if (result.ok) return true

    if (
      dependencies.platform === 'win32' &&
      allowForceRetry &&
      shouldRetryShutdownWithForce(force, result.code)
    ) {
      safeWarn('[xtools] 当前会话已锁定，Windows 要求强制选项才能关机，使用 /f 重试')
      try {
        result = await dependencies.runCommand('shutdown', buildWindowsShutdownArgs(true))
      } catch (error) {
        markTerminalFailure(
          tracker,
          await recordFailure(
            origin,
            'force-retry',
            null,
            `强制重试关机异常：${describeError(error)}`,
          ),
        )
        return false
      }
      if (result.ok) return true
      markTerminalFailure(
        tracker,
        await recordFailure(
          origin,
          'force-retry',
          result.code,
          commandFailureReason(result, '强制重试关机失败'),
        ),
      )
      return false
    }

    markTerminalFailure(
      tracker,
      await recordFailure(
        origin,
        'final-shutdown',
        result.code,
        commandFailureReason(result, '执行关机失败'),
      ),
    )
    return false
  }

  async function clearPersistedTask(
    origin: ShutdownFailureOrigin,
    failureLabel: string,
    tracker: FailureTracker,
  ): Promise<boolean> {
    try {
      if (readTask() !== null) dependencies.setTask(null)
      return true
    } catch (error) {
      markTerminalFailure(
        tracker,
        await recordFailure(
          origin,
          'task-restore',
          null,
          `${failureLabel}：${describeError(error)}`,
        ),
      )
      return false
    }
  }

  async function restorePersistedTask(
    snapshot: ScheduledShutdown,
    origin: ShutdownFailureOrigin,
    tracker: FailureTracker,
  ): Promise<boolean> {
    try {
      if (!sameTask(readTask(), snapshot)) dependencies.setTask({ ...snapshot })
      return true
    } catch (error) {
      markTerminalFailure(
        tracker,
        await recordFailure(
          origin,
          'task-restore',
          null,
          `恢复关机任务失败：${describeError(error)}`,
        ),
      )
      return false
    }
  }

  async function finishImmediateFailure(
    snapshot: ScheduledShutdown,
    tracker: FailureTracker,
  ): Promise<boolean> {
    let beforeOriginalTime: boolean
    try {
      beforeOriginalTime = dependencies.now() < snapshot.scheduledAt
    } catch (error) {
      markTerminalFailure(
        tracker,
        await recordFailure(
          'immediate',
          'task-restore',
          null,
          `判断关机任务时间失败：${describeError(error)}`,
        ),
      )
      return false
    }

    if (beforeOriginalTime) {
      const restored = await restorePersistedTask(snapshot, 'immediate', tracker)
      if (!restored) return false
      try {
        armTimerFor(snapshot)
        return true
      } catch (error) {
        markTerminalFailure(
          tracker,
          await recordFailure(
            'immediate',
            'task-restore',
            null,
            `恢复关机计时器失败：${describeError(error)}`,
          ),
        )
        await clearPersistedTask('immediate', '清理无法恢复计时的关机任务失败', tracker)
        return false
      }
    }
    await clearPersistedTask('immediate', '清理已到期的关机任务失败', tracker)
    return false
  }

  async function executeImmediate(
    snapshot: ScheduledShutdown,
    force: boolean,
    token: number,
  ): Promise<void> {
    let retainTask = false
    const tracker: FailureTracker = { terminalFailure: false, logWriteFailed: false }
    try {
      const gracefulFailed = await runGracefulStage('immediate', tracker)
      if (token !== executionToken) return
      if (gracefulFailed) {
        tracker.terminalFailure = true
        retainTask = await finishImmediateFailure(snapshot, tracker)
        return
      }

      const success = await runFinalShutdown('immediate', force, false, tracker)
      if (token !== executionToken) return
      if (!success) {
        tracker.terminalFailure = true
        retainTask = await finishImmediateFailure(snapshot, tracker)
        return
      }
      await clearPersistedTask('immediate', '清理关机任务失败', tracker)
    } catch (error) {
      markTerminalFailure(
        tracker,
        await recordFailure(
          'immediate',
          'final-shutdown',
          null,
          `立即关机执行异常：${describeError(error)}`,
        ),
      )
      try {
        retainTask = await finishImmediateFailure(snapshot, tracker)
      } catch (finishError) {
        safeError('[xtools] 立即关机失败收尾异常：', finishError)
        retainTask = false
      }
    } finally {
      if (token === executionToken) {
        if (tracker.terminalFailure) setTerminalFailureNotice(tracker.logWriteFailed)
        executing = false
        if (!retainTask) safeStopPowerBlocker()
        emit()
      }
    }
  }

  async function executeScheduled(
    snapshot: ScheduledShutdown,
    token: number,
  ): Promise<void> {
    const tracker: FailureTracker = { terminalFailure: false, logWriteFailed: false }
    try {
      if (dependencies.platform === 'win32') await runGracefulStage('scheduled', tracker)
      if (token !== executionToken) return

      const success = await runFinalShutdown('scheduled', snapshot.force, true, tracker)
      if (!success) tracker.terminalFailure = true
      if (token !== executionToken) return
      await clearPersistedTask('scheduled', '清理关机任务失败', tracker)
    } catch (error) {
      markTerminalFailure(
        tracker,
        await recordFailure(
          'scheduled',
          'final-shutdown',
          null,
          `定时关机执行异常：${describeError(error)}`,
        ),
      )
      try {
        await clearPersistedTask('scheduled', '清理关机任务失败', tracker)
      } catch (finishError) {
        safeError('[xtools] 定时关机失败收尾异常：', finishError)
      }
    } finally {
      if (token === executionToken) {
        if (tracker.terminalFailure) setTerminalFailureNotice(tracker.logWriteFailed)
        executing = false
        safeStopPowerBlocker()
        emit()
      }
    }
  }

  function fireScheduledShutdown(): void {
    const task = readTask()
    if (!task || executing) return

    // 系统时间被回拨等情况下会提前触发，按剩余时间续订
    if (task.scheduledAt - dependencies.now() > 1_000) {
      armTimerFor(task)
      return
    }

    executing = true
    const token = ++executionToken
    failureNotice = null
    emit()
    void executeScheduled(task, token)
  }

  async function clearStartupTask(): Promise<void> {
    try {
      dependencies.setTask(null)
    } catch (error) {
      const logWriteFailed = await recordFailure(
        'startup',
        'recovery',
        null,
        `清理无效或过期的关机任务失败：${describeError(error)}`,
      )
      setTerminalFailureNotice(logWriteFailed)
      emit()
    }
  }

  function init(): void {
    const task = readTask()
    if (!task) return

    if (!Number.isFinite(task.scheduledAt) || task.scheduledAt <= dependencies.now()) {
      void clearStartupTask()
      return
    }
    if (mode === 'unsupported') {
      void clearStartupTask()
      return
    }

    if (dependencies.platform === 'win32') {
      void Promise.resolve()
        .then(() => dependencies.runCommand('shutdown', ['/a']))
        .then(async (result) => {
          if (!result.ok && result.code !== WINDOWS_NO_SHUTDOWN_IN_PROGRESS) {
            const reason = commandFailureReason(result, '清理旧系统关机计划失败')
            safeWarn(`[xtools] ${reason}`)
            const logWriteFailed = await recordFailure('startup', 'recovery', result.code, reason)
            setTerminalFailureNotice(logWriteFailed)
            emit()
          }
        })
        .catch(async (error) => {
          const logWriteFailed = await recordFailure(
            'startup',
            'recovery',
            null,
            `清理旧系统关机计划失败：${describeError(error)}`,
          )
          setTerminalFailureNotice(logWriteFailed)
          emit()
        })
    }

    armTimerFor(task)
    dependencies.startPowerBlocker()
  }

  async function schedule(request: ShutdownScheduleRequest): Promise<ShutdownState> {
    assertNotExecuting('重新安排')
    if (mode === 'unsupported') throw new Error('当前平台不支持定时关机')

    const scheduledAt = request?.scheduledAt
    if (typeof scheduledAt !== 'number' || !Number.isFinite(scheduledAt)) {
      throw new Error('关机时刻无效')
    }
    if (scheduledAt - dependencies.now() < MIN_SHUTDOWN_LEAD_MS) {
      throw new Error('关机时刻过近，请重新选择')
    }

    const task: ScheduledShutdown = {
      scheduledAt: Math.round(scheduledAt),
      force: request.force === true,
    }
    dependencies.setTask(task)
    failureNotice = null
    armTimerFor(task)
    dependencies.startPowerBlocker()
    emit()
    return getState()
  }

  async function cancel(): Promise<ShutdownState> {
    assertNotExecuting('取消')
    const task = readTask()
    const tokenBeforeCancel = executionToken
    clearTimer()
    dependencies.stopPowerBlocker()

    if (task) {
      try {
        dependencies.setTask(null)
      } catch (error) {
        let timerRestoreError: unknown = null
        try {
          armTimerFor(task)
        } catch (restoreError) {
          timerRestoreError = restoreError
        }

        let powerRestoreError: unknown = null
        try {
          dependencies.startPowerBlocker()
        } catch (restoreError) {
          powerRestoreError = restoreError
        }

        let logWriteFailed = await recordFailure(
          'scheduled',
          'task-restore',
          null,
          `清理关机任务失败：${describeError(error)}`,
        )
        if (timerRestoreError) {
          if (
            await recordFailure(
              'scheduled',
              'task-restore',
              null,
              `恢复关机计时器失败：${describeError(timerRestoreError)}`,
            )
          ) {
            logWriteFailed = true
          }
        }
        if (powerRestoreError) {
          if (
            await recordFailure(
              'scheduled',
              'task-restore',
              null,
              `恢复关机电源锁失败：${describeError(powerRestoreError)}`,
            )
          ) {
            logWriteFailed = true
          }
        }

        if (executionToken === tokenBeforeCancel && !executing) {
          setTerminalFailureNotice(logWriteFailed)
          emit()
        }
        throw error
      }
    }
    emit()
    return getState()
  }

  async function startImmediate(
    request: ShutdownImmediateRequest,
  ): Promise<ShutdownState> {
    assertNotExecuting('再次立即关机')
    const task = readTask()
    if (!task) throw new Error('当前没有可立即执行的关机任务')
    if (mode === 'unsupported') throw new Error('当前平台不支持立即关机')

    const snapshot: ScheduledShutdown = { ...task }
    clearTimer()
    executing = true
    const token = ++executionToken
    failureNotice = null
    emit()
    void executeImmediate(snapshot, request?.force === true, token)
    return getState()
  }

  function dismissFailureNotice(id: number): ShutdownState {
    if (failureNotice !== null && failureNotice.id === id) {
      failureNotice = null
      emit()
    }
    return getState()
  }

  return {
    mode: () => mode,
    getState,
    hasPendingShutdown: () => readTask() !== null,
    onStateChange(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    init,
    schedule,
    cancel,
    startImmediate,
    dismissFailureNotice,
    isExecuting: () => executing,
  }
}
