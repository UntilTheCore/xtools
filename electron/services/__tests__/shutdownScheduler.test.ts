import { describe, expect, it, vi } from 'vitest'
import type { ScheduledShutdown } from '../../shared/shutdown-ipc'
import type { ShutdownFailureEntry } from '../shutdownFailureLog'
import {
  createShutdownScheduler,
  type ShutdownCommandResult,
  type ShutdownGracefulResult,
  type ShutdownScheduler,
  type ShutdownSchedulerLogger,
} from '../shutdownSchedulerCore'

interface Deferred<T> {
  promise: Promise<T>
  resolve: (value: T) => void
  reject: (reason?: unknown) => void
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise
    reject = rejectPromise
  })
  return { promise, resolve, reject }
}

async function flushAsync(): Promise<void> {
  await new Promise<void>((resolve) => setImmediate(resolve))
}

async function waitForIdle(scheduler: ShutdownScheduler): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (!scheduler.isExecuting()) return
    await flushAsync()
  }
  throw new Error('调度器未在预期时间内结束执行')
}

class FakeTimer {
  private sequence = 0
  private nextSetError: Error | null = null
  readonly entries = new Map<number, { callback: () => void; delay: number }>()
  readonly setCalls: Array<{ id: number; delay: number }> = []
  readonly setAttemptDelays: number[] = []
  readonly clearCalls: number[] = []

  set = (callback: () => void, delay: number): number => {
    this.setAttemptDelays.push(delay)
    if (this.nextSetError) {
      const error = this.nextSetError
      this.nextSetError = null
      throw error
    }
    const id = ++this.sequence
    this.entries.set(id, { callback, delay })
    this.setCalls.push({ id, delay })
    return id
  }

  clear = (handle: unknown): void => {
    const id = Number(handle)
    this.clearCalls.push(id)
    this.entries.delete(id)
  }

  failNextSet(error: Error): void {
    this.nextSetError = error
  }

  fireNext(): void {
    const next = this.entries.entries().next()
    if (next.done) throw new Error('没有待触发的计时器')
    const [id, entry] = next.value
    this.entries.delete(id)
    entry.callback()
  }
}

interface HarnessOptions {
  platform?: NodeJS.Platform
  now?: number
  task?: ScheduledShutdown | null
  runGraceful?: () => Promise<ShutdownGracefulResult>
  runCommand?: (command: string, args: string[]) => Promise<ShutdownCommandResult>
  appendFailure?: (entry: ShutdownFailureEntry) => Promise<void>
  isProcessAlive?: () => boolean
}

function makeHarness(options: HarnessOptions = {}) {
  let currentNow = options.now ?? 50_000
  let persistedTask = options.task ? { ...options.task } : null
  let runGracefulImpl =
    options.runGraceful ?? (async (): Promise<ShutdownGracefulResult> => ({ executed: false, failures: [] }))
  let runCommandImpl =
    options.runCommand ??
    (async (): Promise<ShutdownCommandResult> => ({ ok: true, code: 0, message: '' }))
  let appendFailureImpl = options.appendFailure ?? (async (): Promise<void> => undefined)
  let isProcessAliveImpl = options.isProcessAlive ?? (() => true)
  let setTaskHook: ((task: ScheduledShutdown | null) => void) | null = null

  const events: string[] = []
  const failureEntries: ShutdownFailureEntry[] = []
  const timer = new FakeTimer()
  const gracefulCalls = vi.fn(async (): Promise<ShutdownGracefulResult> => {
    events.push('graceful')
    return runGracefulImpl()
  })
  const runCommand = vi.fn(
    async (command: string, args: string[]): Promise<ShutdownCommandResult> => {
      events.push(`command:${command} ${args.join(' ')}`)
      return runCommandImpl(command, args)
    },
  )
  const appendFailure = vi.fn(async (entry: ShutdownFailureEntry): Promise<void> => {
    failureEntries.push(entry)
    events.push(`log:${entry.stage}`)
    return appendFailureImpl(entry)
  })
  const setTask = vi.fn((task: ScheduledShutdown | null): void => {
    setTaskHook?.(task)
    persistedTask = task ? { ...task } : null
  })
  const startPowerBlocker = vi.fn((): void => {
    events.push('power:start')
  })
  const stopPowerBlocker = vi.fn((): void => {
    events.push('power:stop')
  })
  const logger: ShutdownSchedulerLogger = {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }

  const scheduler = createShutdownScheduler({
    platform: options.platform ?? 'win32',
    now: () => currentNow,
    getTask: () => (persistedTask ? { ...persistedTask } : null),
    setTask,
    runGraceful: gracefulCalls,
    runCommand,
    appendFailure,
    timer: { set: timer.set, clear: timer.clear },
    startPowerBlocker,
    stopPowerBlocker,
    logger,
    isProcessAlive: () => isProcessAliveImpl(),
  })

  return {
    scheduler,
    timer,
    events,
    failureEntries,
    gracefulCalls,
    runCommand,
    appendFailure,
    setTask,
    startPowerBlocker,
    stopPowerBlocker,
    logger,
    get task() {
      return persistedTask
    },
    set task(task: ScheduledShutdown | null) {
      persistedTask = task ? { ...task } : null
    },
    setNow(now: number) {
      currentNow = now
    },
    setRunGraceful(implementation: () => Promise<ShutdownGracefulResult>) {
      runGracefulImpl = implementation
    },
    setRunCommand(
      implementation: (command: string, args: string[]) => Promise<ShutdownCommandResult>,
    ) {
      runCommandImpl = implementation
    },
    setAppendFailure(implementation: (entry: ShutdownFailureEntry) => Promise<void>) {
      appendFailureImpl = implementation
    },
    setProcessAlive(implementation: () => boolean) {
      isProcessAliveImpl = implementation
    },
    setSetTaskHook(hook: ((task: ScheduledShutdown | null) => void) | null) {
      setTaskHook = hook
    },
    resetEvents() {
      events.length = 0
      failureEntries.length = 0
      timer.setCalls.length = 0
      timer.setAttemptDelays.length = 0
      timer.clearCalls.length = 0
      gracefulCalls.mockClear()
      runCommand.mockClear()
      appendFailure.mockClear()
      setTask.mockClear()
      startPowerBlocker.mockClear()
      stopPowerBlocker.mockClear()
      vi.mocked(logger.info).mockClear()
      vi.mocked(logger.warn).mockClear()
      vi.mocked(logger.error).mockClear()
    },
  }
}

async function initAndReset(harness: ReturnType<typeof makeHarness>): Promise<void> {
  harness.scheduler.init()
  await flushAsync()
  harness.resetEvents()
}

describe('shutdownSchedulerCore', () => {
  it('rejects immediate shutdown when there is no active task', async () => {
    const harness = makeHarness()

    await expect(harness.scheduler.startImmediate({ force: false })).rejects.toThrow(
      '没有可立即执行的关机任务',
    )
    expect(harness.gracefulCalls).not.toHaveBeenCalled()
    expect(harness.runCommand).not.toHaveBeenCalled()
  })

  it('immediate uses temporary force, returns executing state and clears task on success', async () => {
    const harness = makeHarness({
      task: { scheduledAt: 100_000, force: false },
      now: 50_000,
    })
    await initAndReset(harness)
    const gracefulGate = deferred<ShutdownGracefulResult>()
    harness.setRunGraceful(() => gracefulGate.promise)

    const returned = await harness.scheduler.startImmediate({ force: true })

    expect(returned.executing).toBe(true)
    expect(returned.task).toEqual({ scheduledAt: 100_000, force: false })
    expect(harness.task).toEqual({ scheduledAt: 100_000, force: false })
    expect(harness.timer.entries.size).toBe(0)
    expect(harness.runCommand).not.toHaveBeenCalled()
    expect(harness.scheduler.isExecuting()).toBe(true)

    gracefulGate.resolve({ executed: true, failures: [] })
    await waitForIdle(harness.scheduler)

    expect(harness.gracefulCalls).toHaveBeenCalledTimes(1)
    expect(harness.runCommand).toHaveBeenCalledTimes(1)
    expect(harness.runCommand).toHaveBeenCalledWith('shutdown', ['/s', '/t', '0', '/f'])
    expect(harness.task).toBeNull()
    expect(harness.failureEntries).toEqual([])
    expect(harness.scheduler.getState()).toMatchObject({
      task: null,
      failureNotice: null,
      executing: false,
    })
    expect(harness.stopPowerBlocker).toHaveBeenCalledTimes(1)
  })

  it('immediate graceful failures are logged separately, abort final command and set one terminal notice', async () => {
    const harness = makeHarness({
      task: { scheduledAt: 100_000, force: false },
      now: 50_000,
    })
    await initAndReset(harness)
    const logGate = deferred<void>()
    harness.setRunGraceful(async () => ({
      executed: true,
      failures: ['VMware A：执行超时', 'VMware B：虚拟机被锁定'],
    }))
    harness.setAppendFailure(() => logGate.promise)

    await harness.scheduler.startImmediate({ force: false })
    await flushAsync()

    expect(harness.scheduler.isExecuting()).toBe(true)
    expect(harness.runCommand).not.toHaveBeenCalled()
    expect(harness.timer.entries.size).toBe(0)
    expect(harness.task).toEqual({ scheduledAt: 100_000, force: false })

    logGate.resolve(undefined)
    await waitForIdle(harness.scheduler)

    expect(harness.runCommand).not.toHaveBeenCalled()
    expect(harness.failureEntries).toEqual([
      expect.objectContaining({
        origin: 'immediate',
        stage: 'graceful',
        code: null,
        reason: 'VMware A：执行超时',
      }),
      expect.objectContaining({
        origin: 'immediate',
        stage: 'graceful',
        code: null,
        reason: 'VMware B：虚拟机被锁定',
      }),
    ])
    expect(harness.task).toEqual({ scheduledAt: 100_000, force: false })
    expect([...harness.timer.entries.values()].map((entry) => entry.delay)).toEqual([50_000])
    expect(harness.stopPowerBlocker).not.toHaveBeenCalled()
    expect(harness.scheduler.getState()).toMatchObject({
      task: { scheduledAt: 100_000, force: false },
      failureNotice: { id: 1, kind: 'shutdown-failed' },
      executing: false,
    })
  })

  it('immediate graceful exception aborts final command', async () => {
    const harness = makeHarness({
      task: { scheduledAt: 100_000, force: false },
      now: 50_000,
    })
    harness.setRunGraceful(async () => {
      throw new Error('vmrun crashed')
    })

    await harness.scheduler.startImmediate({ force: false })
    await waitForIdle(harness.scheduler)

    expect(harness.runCommand).not.toHaveBeenCalled()
    expect(harness.failureEntries).toHaveLength(1)
    expect(harness.failureEntries[0]).toMatchObject({
      origin: 'immediate',
      stage: 'graceful',
      code: null,
    })
    expect(harness.failureEntries[0]?.reason).toContain('vmrun crashed')
    expect(harness.task).toEqual({ scheduledAt: 100_000, force: false })
  })

  it('immediate failure after the original time clears the task without retrying', async () => {
    const harness = makeHarness({
      task: { scheduledAt: 40_000, force: false },
      now: 50_000,
    })
    harness.setRunGraceful(async () => ({ executed: true, failures: ['优雅关机失败'] }))

    await harness.scheduler.startImmediate({ force: false })
    await waitForIdle(harness.scheduler)

    expect(harness.runCommand).not.toHaveBeenCalled()
    expect(harness.failureEntries).toHaveLength(1)
    expect(harness.task).toBeNull()
    expect(harness.timer.entries.size).toBe(0)
    expect(harness.stopPowerBlocker).toHaveBeenCalledTimes(1)
    expect(harness.scheduler.getState()).toMatchObject({
      task: null,
      executing: false,
      failureNotice: { id: 1, kind: 'shutdown-failed' },
    })
  })

  it('immediate final 1271 failure does not auto retry and logs final-shutdown', async () => {
    const harness = makeHarness({
      task: { scheduledAt: 100_000, force: false },
      now: 50_000,
    })
    await initAndReset(harness)
    harness.setRunCommand(async () => ({ ok: false, code: 1271, message: '计算机已锁定' }))

    await harness.scheduler.startImmediate({ force: false })
    await waitForIdle(harness.scheduler)

    expect(harness.runCommand).toHaveBeenCalledTimes(1)
    expect(harness.runCommand).toHaveBeenCalledWith('shutdown', ['/s', '/t', '0'])
    expect(harness.failureEntries).toEqual([
      expect.objectContaining({
        origin: 'immediate',
        stage: 'final-shutdown',
        code: 1271,
      }),
    ])
    expect(harness.failureEntries.some((entry) => entry.stage === 'force-retry')).toBe(false)
    expect(harness.task).toEqual({ scheduledAt: 100_000, force: false })
    expect(harness.timer.entries.size).toBe(1)
  })

  it('execution latch rejects schedule, cancel and startImmediate while executing', async () => {
    const harness = makeHarness({
      task: { scheduledAt: 100_000, force: false },
      now: 50_000,
    })
    await initAndReset(harness)
    const gracefulGate = deferred<ShutdownGracefulResult>()
    harness.setRunGraceful(() => gracefulGate.promise)

    await harness.scheduler.startImmediate({ force: false })

    await expect(
      harness.scheduler.schedule({ scheduledAt: 200_000, force: false }),
    ).rejects.toThrow('正在执行')
    await expect(harness.scheduler.cancel()).rejects.toThrow('正在执行')
    await expect(harness.scheduler.startImmediate({ force: false })).rejects.toThrow('正在执行')
    expect(harness.runCommand).not.toHaveBeenCalled()
    expect(harness.task).toEqual({ scheduledAt: 100_000, force: false })
    expect(harness.timer.entries.size).toBe(0)

    gracefulGate.resolve({ executed: false, failures: [] })
    await waitForIdle(harness.scheduler)
    expect(harness.runCommand).toHaveBeenCalledTimes(1)
  })

  it('records task-restore when restoring the original task snapshot fails', async () => {
    const harness = makeHarness({
      task: { scheduledAt: 100_000, force: false },
      now: 50_000,
    })
    await initAndReset(harness)
    harness.setRunGraceful(async () => {
      harness.task = null
      return { executed: false, failures: ['优雅关机失败'] }
    })
    harness.setSetTaskHook((task) => {
      if (task !== null) throw new Error('settings read-only')
    })

    await harness.scheduler.startImmediate({ force: false })
    await waitForIdle(harness.scheduler)

    expect(harness.failureEntries.map((entry) => entry.stage)).toEqual([
      'graceful',
      'task-restore',
    ])
    expect(harness.failureEntries[1]).toMatchObject({
      origin: 'immediate',
      stage: 'task-restore',
      code: null,
    })
    expect(harness.failureEntries[1]?.reason).toContain('settings read-only')
    expect(harness.timer.entries.size).toBe(0)
    expect(harness.stopPowerBlocker).toHaveBeenCalledTimes(1)
    expect(harness.scheduler.isExecuting()).toBe(false)
  })

  it('catches timer restore failure after immediate failure and always finishes executing', async () => {
    const harness = makeHarness({
      task: { scheduledAt: 100_000, force: false },
      now: 50_000,
    })
    await initAndReset(harness)
    harness.setRunGraceful(async () => ({ executed: true, failures: ['优雅关机失败'] }))
    harness.timer.failNextSet(new Error('timer unavailable'))

    const unhandled: unknown[] = []
    const onUnhandledRejection = (reason: unknown): void => {
      unhandled.push(reason)
    }
    process.on('unhandledRejection', onUnhandledRejection)
    try {
      await harness.scheduler.startImmediate({ force: false })
      await waitForIdle(harness.scheduler)
      await flushAsync()
      expect(unhandled).toEqual([])
    } finally {
      process.off('unhandledRejection', onUnhandledRejection)
    }

    expect(harness.failureEntries.map((entry) => entry.stage)).toEqual([
      'graceful',
      'task-restore',
    ])
    expect(harness.failureEntries[1]).toMatchObject({
      origin: 'immediate',
      stage: 'task-restore',
      code: null,
    })
    expect(harness.failureEntries[1]?.reason).toContain('timer unavailable')
    expect(harness.timer.setAttemptDelays).toEqual([50_000])
    expect(harness.timer.entries.size).toBe(0)
    expect(harness.task).toBeNull()
    expect(harness.stopPowerBlocker).toHaveBeenCalledTimes(1)
    expect(harness.scheduler.isExecuting()).toBe(false)
    expect(harness.scheduler.getState().failureNotice).toEqual({
      id: 1,
      kind: 'shutdown-failed',
    })
  })

  it('continues recording when cleanup after timer restore failure also fails', async () => {
    const harness = makeHarness({
      task: { scheduledAt: 100_000, force: false },
      now: 50_000,
    })
    await initAndReset(harness)
    harness.setRunGraceful(async () => ({ executed: true, failures: ['优雅关机失败'] }))
    harness.timer.failNextSet(new Error('timer unavailable'))
    harness.setSetTaskHook((task) => {
      if (task === null) throw new Error('settings locked')
    })

    await harness.scheduler.startImmediate({ force: false })
    await waitForIdle(harness.scheduler)

    expect(harness.failureEntries.map((entry) => entry.stage)).toEqual([
      'graceful',
      'task-restore',
      'task-restore',
    ])
    expect(harness.failureEntries[1]?.reason).toContain('timer unavailable')
    expect(harness.failureEntries[2]?.reason).toContain('settings locked')
    expect(harness.task).toEqual({ scheduledAt: 100_000, force: false })
    expect(harness.timer.entries.size).toBe(0)
    expect(harness.stopPowerBlocker).toHaveBeenCalledTimes(1)
    expect(harness.scheduler.isExecuting()).toBe(false)
    expect(harness.scheduler.getState().failureNotice).toEqual({
      id: 1,
      kind: 'shutdown-failed',
    })
  })

  it('log write failure falls back to console without changing immediate shutdown policy', async () => {
    const harness = makeHarness({
      task: { scheduledAt: 100_000, force: false },
      now: 50_000,
    })
    await initAndReset(harness)
    harness.setRunGraceful(async () => ({ executed: true, failures: ['优雅关机失败原因'] }))
    harness.setAppendFailure(async () => {
      throw new Error('disk full')
    })

    await harness.scheduler.startImmediate({ force: false })
    await waitForIdle(harness.scheduler)

    expect(harness.runCommand).not.toHaveBeenCalled()
    expect(harness.task).toEqual({ scheduledAt: 100_000, force: false })
    expect(harness.timer.entries.size).toBe(1)
    expect(harness.scheduler.getState().failureNotice).toEqual({
      id: 1,
      kind: 'log-write-failed',
    })
    const consoleText = vi
      .mocked(harness.logger.error)
      .mock.calls.flat()
      .map((value) => String(value))
      .join(' ')
    expect(consoleText).toContain('优雅关机失败原因')
    expect(consoleText).toContain('disk full')
  })

  it('uses monotonic notice ids, keeps repeated failures visible, dismisses by id and clears on reschedule', async () => {
    const harness = makeHarness({
      task: { scheduledAt: 40_000, force: false },
      now: 50_000,
      appendFailure: async () => {
        throw new Error('disk full')
      },
      isProcessAlive: () => false,
    })
    harness.setRunGraceful(async () => ({ executed: true, failures: ['重复失败'] }))

    await harness.scheduler.startImmediate({ force: false })
    await waitForIdle(harness.scheduler)
    expect(harness.scheduler.getState().failureNotice).toEqual({
      id: 1,
      kind: 'shutdown-failed',
    })
    expect(harness.scheduler.dismissFailureNotice(999).failureNotice?.id).toBe(1)
    expect(harness.scheduler.dismissFailureNotice(1).failureNotice).toBeNull()

    await harness.scheduler.schedule({ scheduledAt: 100_000, force: false })
    await harness.scheduler.startImmediate({ force: false })
    await waitForIdle(harness.scheduler)
    expect(harness.scheduler.getState().failureNotice).toEqual({
      id: 2,
      kind: 'shutdown-failed',
    })
    expect(harness.timer.entries.size).toBe(1)

    await harness.scheduler.schedule({ scheduledAt: 200_000, force: false })
    expect(harness.scheduler.getState().failureNotice).toBeNull()

    await harness.scheduler.startImmediate({ force: false })
    await waitForIdle(harness.scheduler)
    expect(harness.scheduler.getState().failureNotice?.id).toBe(3)
    expect(harness.scheduler.dismissFailureNotice(2).failureNotice?.id).toBe(3)
    expect(harness.scheduler.dismissFailureNotice(3).failureNotice).toBeNull()
  })

  it('startImmediate clears an existing failure notice as soon as the new flow starts', async () => {
    const harness = makeHarness({
      task: { scheduledAt: 40_000, force: false },
      now: 50_000,
      appendFailure: async () => {
        throw new Error('disk full')
      },
    })
    harness.setRunGraceful(async () => ({ executed: true, failures: ['第一次失败'] }))
    await harness.scheduler.startImmediate({ force: false })
    await waitForIdle(harness.scheduler)
    expect(harness.scheduler.getState().failureNotice?.id).toBe(1)

    harness.task = { scheduledAt: 100_000, force: false }
    const gracefulGate = deferred<ShutdownGracefulResult>()
    harness.setRunGraceful(() => gracefulGate.promise)
    const returned = await harness.scheduler.startImmediate({ force: false })

    expect(returned.executing).toBe(true)
    expect(returned.failureNotice).toBeNull()
    gracefulGate.resolve({ executed: false, failures: [] })
    await waitForIdle(harness.scheduler)
  })

  it('scheduled graceful failures are logged separately and final success leaves no notice', async () => {
    const harness = makeHarness({
      task: { scheduledAt: 50_000, force: false },
      now: 49_000,
    })
    await initAndReset(harness)
    harness.setNow(50_000)
    harness.setRunGraceful(async () => ({
      executed: true,
      failures: ['虚拟机 A 挂起失败', '虚拟机 B 挂起失败'],
    }))

    harness.timer.fireNext()
    await waitForIdle(harness.scheduler)

    expect(harness.runCommand).toHaveBeenCalledTimes(1)
    expect(harness.failureEntries).toEqual([
      expect.objectContaining({
        origin: 'scheduled',
        stage: 'graceful',
        code: null,
        reason: '虚拟机 A 挂起失败',
      }),
      expect.objectContaining({
        origin: 'scheduled',
        stage: 'graceful',
        code: null,
        reason: '虚拟机 B 挂起失败',
      }),
    ])
    expect(harness.task).toBeNull()
    expect(harness.stopPowerBlocker).toHaveBeenCalledTimes(1)
    expect(harness.scheduler.getState().failureNotice).toBeNull()
    expect(harness.events.indexOf('graceful')).toBeLessThan(
      harness.events.indexOf('log:graceful'),
    )
    expect(harness.events.indexOf('log:graceful')).toBeLessThan(
      harness.events.indexOf('command:shutdown /s /t 0'),
    )
  })

  it('scheduled graceful log failure leaves no notice when final shutdown succeeds', async () => {
    const harness = makeHarness({
      task: { scheduledAt: 50_000, force: false },
      now: 49_000,
      appendFailure: async () => {
        throw new Error('disk full')
      },
    })
    await initAndReset(harness)
    harness.setNow(50_000)
    harness.setRunGraceful(async () => ({
      executed: true,
      failures: ['虚拟机 A 挂起失败', '虚拟机 B 挂起失败'],
    }))

    harness.timer.fireNext()
    await waitForIdle(harness.scheduler)

    expect(harness.runCommand).toHaveBeenCalledTimes(1)
    expect(harness.failureEntries).toHaveLength(2)
    expect(harness.task).toBeNull()
    expect(harness.scheduler.getState().failureNotice).toBeNull()
    expect(harness.logger.error).toHaveBeenCalledTimes(2)
  })

  it('scheduled 1271 retry success does not write a failure log', async () => {
    const harness = makeHarness({
      task: { scheduledAt: 50_000, force: false },
      now: 49_000,
    })
    await initAndReset(harness)
    harness.setNow(50_000)
    let calls = 0
    harness.setRunCommand(async () => {
      calls += 1
      return calls === 1
        ? { ok: false, code: 1271, message: '计算机已锁定' }
        : { ok: true, code: 0, message: '' }
    })

    harness.timer.fireNext()
    await waitForIdle(harness.scheduler)

    expect(harness.runCommand).toHaveBeenCalledTimes(2)
    expect(harness.runCommand).toHaveBeenNthCalledWith(1, 'shutdown', ['/s', '/t', '0'])
    expect(harness.runCommand).toHaveBeenNthCalledWith(2, 'shutdown', ['/s', '/t', '0', '/f'])
    expect(harness.failureEntries).toEqual([])
    expect(harness.task).toBeNull()
    expect(harness.scheduler.getState().failureNotice).toBeNull()
  })

  it('scheduled 1271 retry failure only logs force-retry and clears the task', async () => {
    const harness = makeHarness({
      task: { scheduledAt: 50_000, force: false },
      now: 49_000,
    })
    await initAndReset(harness)
    harness.setNow(50_000)
    let calls = 0
    harness.setRunCommand(async () => {
      calls += 1
      return calls === 1
        ? { ok: false, code: 1271, message: '计算机已锁定' }
        : { ok: false, code: 5, message: '拒绝访问' }
    })

    harness.timer.fireNext()
    await waitForIdle(harness.scheduler)

    expect(harness.failureEntries).toHaveLength(1)
    expect(harness.failureEntries[0]).toMatchObject({
      origin: 'scheduled',
      stage: 'force-retry',
      code: 5,
    })
    expect(harness.failureEntries[0]?.reason).toContain('拒绝访问')
    expect(harness.task).toBeNull()
    expect(harness.scheduler.getState().failureNotice?.kind).toBe('shutdown-failed')
  })

  it('scheduled final failure records earlier graceful failures and sets a terminal notice', async () => {
    const harness = makeHarness({
      task: { scheduledAt: 50_000, force: false },
      now: 49_000,
    })
    await initAndReset(harness)
    harness.setNow(50_000)
    harness.setRunGraceful(async () => ({ executed: true, failures: ['优雅准备失败'] }))
    harness.setRunCommand(async () => ({ ok: false, code: 3, message: '系统拒绝关机' }))

    harness.timer.fireNext()
    await waitForIdle(harness.scheduler)

    expect(harness.failureEntries).toEqual([
      expect.objectContaining({
        origin: 'scheduled',
        stage: 'graceful',
        code: null,
        reason: '优雅准备失败',
      }),
      expect.objectContaining({
        origin: 'scheduled',
        stage: 'final-shutdown',
        code: 3,
      }),
    ])
    expect(harness.task).toBeNull()
    expect(harness.scheduler.getState().failureNotice).toEqual({
      id: 1,
      kind: 'shutdown-failed',
    })
  })

  it('does not set an ordinary shutdown-failed notice when the process is no longer alive', async () => {
    const harness = makeHarness({
      task: { scheduledAt: 50_000, force: false },
      now: 49_000,
      isProcessAlive: () => false,
    })
    await initAndReset(harness)
    harness.setNow(50_000)
    harness.setRunCommand(async () => ({ ok: false, code: 3, message: '系统拒绝关机' }))

    harness.timer.fireNext()
    await waitForIdle(harness.scheduler)

    expect(harness.failureEntries).toHaveLength(1)
    expect(harness.scheduler.getState().failureNotice).toBeNull()
  })

  it('scheduled success clears the task without writing a log', async () => {
    const harness = makeHarness({
      task: { scheduledAt: 50_000, force: true },
      now: 49_000,
    })
    await initAndReset(harness)
    harness.setNow(50_000)

    harness.timer.fireNext()
    await waitForIdle(harness.scheduler)

    expect(harness.runCommand).toHaveBeenCalledWith('shutdown', ['/s', '/t', '0', '/f'])
    expect(harness.failureEntries).toEqual([])
    expect(harness.task).toBeNull()
    expect(harness.scheduler.getState()).toMatchObject({
      task: null,
      failureNotice: null,
      executing: false,
    })
  })

  it('records task-restore when clearing a completed task fails', async () => {
    const harness = makeHarness({
      task: { scheduledAt: 50_000, force: false },
      now: 49_000,
    })
    await initAndReset(harness)
    harness.setNow(50_000)
    harness.setSetTaskHook((task) => {
      if (task === null) throw new Error('settings write failed')
    })

    harness.timer.fireNext()
    await waitForIdle(harness.scheduler)

    expect(harness.failureEntries).toEqual([
      expect.objectContaining({
        origin: 'scheduled',
        stage: 'task-restore',
        code: null,
      }),
    ])
    expect(harness.failureEntries[0]?.reason).toContain('settings write failed')
    expect(harness.scheduler.getState().failureNotice?.kind).toBe('shutdown-failed')
  })

  it('cancel task cleanup failure restores timer and power blocker before rejecting', async () => {
    const harness = makeHarness({
      task: { scheduledAt: 100_000, force: false },
      now: 50_000,
    })
    await initAndReset(harness)
    harness.setSetTaskHook((task) => {
      if (task === null) throw new Error('settings write failed')
    })

    await expect(harness.scheduler.cancel()).rejects.toThrow('settings write failed')

    expect(harness.task).toEqual({ scheduledAt: 100_000, force: false })
    expect([...harness.timer.entries.values()].map((entry) => entry.delay)).toEqual([50_000])
    expect(harness.stopPowerBlocker).toHaveBeenCalledTimes(1)
    expect(harness.startPowerBlocker).toHaveBeenCalledTimes(1)
    expect(harness.failureEntries).toEqual([
      expect.objectContaining({
        origin: 'scheduled',
        stage: 'task-restore',
        code: null,
      }),
    ])
    expect(harness.failureEntries[0]?.reason).toContain('settings write failed')
    expect(harness.scheduler.getState().failureNotice?.id).toBe(1)

    harness.setSetTaskHook(null)
    harness.setNow(100_000)
    harness.timer.fireNext()
    await waitForIdle(harness.scheduler)
    expect(harness.runCommand).toHaveBeenCalledTimes(1)
    expect(harness.task).toBeNull()
  })

  it('startup ignores Windows 1116 but records other legacy plan cleanup failures as recovery', async () => {
    const ignored = makeHarness({
      task: { scheduledAt: 100_000, force: false },
      now: 50_000,
      runCommand: async () => ({ ok: false, code: 1116, message: '没有进行中的关机' }),
    })
    ignored.scheduler.init()
    await flushAsync()
    expect(ignored.failureEntries).toEqual([])

    const failed = makeHarness({
      task: { scheduledAt: 100_000, force: false },
      now: 50_000,
      runCommand: async () => ({ ok: false, code: 5, message: '拒绝访问' }),
    })
    failed.scheduler.init()
    await flushAsync()

    expect(failed.failureEntries).toEqual([
      expect.objectContaining({
        origin: 'startup',
        stage: 'recovery',
        code: 5,
      }),
    ])
    expect(failed.failureEntries[0]?.reason).toContain('拒绝访问')
  })

  it('startup invalid or expired task cleanup failure records recovery', async () => {
    const harness = makeHarness({
      task: { scheduledAt: 40_000, force: false },
      now: 50_000,
    })
    harness.setSetTaskHook(() => {
      throw new Error('settings locked')
    })

    harness.scheduler.init()
    await flushAsync()

    expect(harness.failureEntries).toEqual([
      expect.objectContaining({
        origin: 'startup',
        stage: 'recovery',
        code: null,
      }),
    ])
    expect(harness.failureEntries[0]?.reason).toContain('settings locked')
    expect(harness.timer.entries.size).toBe(0)
    expect(harness.startPowerBlocker).not.toHaveBeenCalled()
  })
})
