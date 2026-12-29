import { useCallback, useEffect, useState } from 'react'
import {
  GRACEFUL_CHANNELS,
  type GracefulState,
  type GracefulUpdateRequest,
} from '@shared/graceful-ipc'
import { formatRemaining } from '@shared/shutdown-format'
import {
  SHUTDOWN_CHANNELS,
  type OpenFailureLogResult,
  type ShutdownScheduleRequest,
  type ShutdownState,
} from '@shared/shutdown-ipc'
import { DesktopIcon, HistoryIcon, PowerIcon } from '@/components/icons'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { invoke, platform, subscribe } from '@/lib/ipc'
import { cn } from '@/lib/utils'
import { CancelShutdownDialog } from './CancelShutdownDialog'
import {
  consumeCancelDialogRequest,
  usePendingCancelDialog,
} from './cancelDialogRequest'
import { GracefulProgramsDialog } from './GracefulProgramsDialog'
import {
  describeExecutingGraceful,
  gracefulEnabledLabel,
  summarizeGracefulShutdown,
} from './gracefulLogic'
import { ImmediateShutdownDialog } from './ImmediateShutdownDialog'
import { ShutdownConfirmDialog } from './ShutdownConfirmDialog'
import { ToolPanel } from './ToolPanel'
import {
  CLOCK_STEP_MINUTES,
  FAILURE_LOG_FEEDBACK_MESSAGES,
  PRESET_MINUTES,
  POSTPONE_MINUTES,
  WARNING_LEAD_MS,
  buildImmediateShutdownRequest,
  failureLogFeedback,
  failureNoticeMessage,
  formatClockTime,
  formatTargetTime,
  normalizeClockTime,
  presetTargetAt,
  resolveClockTarget,
  shouldShowFailureNotice,
  type FailureLogFeedback,
} from './shutdownLogic'

const DEFAULT_PRESET = PRESET_MINUTES[0]

/** 去掉 Electron 在 invoke 失败时追加的远程调用前缀 */
function messageOf(cause: unknown): string {
  const raw = cause instanceof Error ? cause.message : String(cause)
  return raw.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '')
}

export interface ShutdownCardProps {
  expanded: boolean
  onToggle: () => void
}

/** 定时关机卡片：安排、提醒、推迟、取消或立即执行当前任务，并提供失败提示与日志入口。 */
export function ShutdownCard({ expanded, onToggle }: ShutdownCardProps) {
  const [state, setState] = useState<ShutdownState | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const [preset, setPreset] = useState<number | null>(DEFAULT_PRESET)
  const [clock, setClock] = useState(() =>
    formatClockTime(presetTargetAt(Date.now(), DEFAULT_PRESET)),
  )
  const [force, setForce] = useState(false)
  const [draft, setDraft] = useState<ShutdownScheduleRequest | null>(null)
  const [immediateOpen, setImmediateOpen] = useState(false)
  const [immediateForce, setImmediateForce] = useState(false)
  const [cancelOpen, setCancelOpen] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [dismissedNoticeIds, setDismissedNoticeIds] = useState<ReadonlySet<number>>(
    () => new Set<number>(),
  )
  const [dismissingNoticeId, setDismissingNoticeId] = useState<number | null>(null)
  const [logPending, setLogPending] = useState(false)
  const [logFeedback, setLogFeedback] = useState<FailureLogFeedback | null>(null)
  const [graceful, setGraceful] = useState<GracefulState | null>(null)
  const [gracefulPending, setGracefulPending] = useState(false)
  const [gracefulError, setGracefulError] = useState<string | null>(null)
  const [programsOpen, setProgramsOpen] = useState(false)
  const pendingCancelRequest = usePendingCancelDialog()

  useEffect(() => {
    let active = true
    invoke<ShutdownState>(SHUTDOWN_CHANNELS.get)
      .then((next) => {
        if (active) setState(next)
      })
      .catch((cause: unknown) => {
        if (active) setError(messageOf(cause))
      })
    const unsubscribe = subscribe<ShutdownState>(SHUTDOWN_CHANNELS.state, (next) => setState(next))
    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  // 优雅关机仅 Windows 实现；其他平台不读取也不渲染入口
  useEffect(() => {
    if (platform !== 'win32') return
    let active = true
    invoke<GracefulState>(GRACEFUL_CHANNELS.get)
      .then((next) => {
        if (active) setGraceful(next)
      })
      .catch((cause: unknown) => {
        if (active) setGracefulError(messageOf(cause))
      })
    return () => {
      active = false
    }
  }, [])

  const updateGraceful = useCallback(
    async (patch: GracefulUpdateRequest) => {
      if (gracefulPending) return
      setGracefulPending(true)
      setGracefulError(null)
      try {
        setGraceful(await invoke<GracefulState>(GRACEFUL_CHANNELS.update, patch))
      } catch (cause) {
        setGracefulError(messageOf(cause))
      } finally {
        setGracefulPending(false)
      }
    },
    [gracefulPending],
  )

  // 剩余时间与"今天 / 明天"文案都依赖当前时间
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1_000)
    return () => clearInterval(id)
  }, [])

  const task = state?.task ?? null

  const executing = state?.executing === true
  const gracefulSupported = platform === 'win32'
  const gracefulEnabled = graceful?.enabled ?? true
  const gracefulControlsDisabled = graceful === null || gracefulPending || executing
  const confirmGracefulText = gracefulSupported
    ? summarizeGracefulShutdown(graceful, platform)
    : null
  const primaryProgram = graceful?.items[0] ?? null

  // 托盘触发：等任务状态就绪后打开取消确认弹窗；任务已不存在则直接丢弃请求
  useEffect(() => {
    if (!pendingCancelRequest || state === null) return
    if (task && !executing) setCancelOpen(true)
    consumeCancelDialogRequest()
  }, [pendingCancelRequest, state, task, executing])

  // 进入执行阶段后关闭立即、取消与优雅程序弹窗
  useEffect(() => {
    if (executing) {
      setImmediateOpen(false)
      setProgramsOpen(false)
      setCancelOpen(false)
    }
  }, [executing])

  const failureNotice = state?.failureNotice ?? null
  const visibleFailureNotice = shouldShowFailureNotice(failureNotice, dismissedNoticeIds)
    ? failureNotice
    : null
  const unsupported = state?.mode === 'unsupported'
  const forceSupported = platform === 'win32'
  const locked = task !== null
  const formDisabled = locked || unsupported
  const remaining = task ? Math.max(0, task.scheduledAt - now) : 0
  const expired = task !== null && remaining === 0
  const warning = task !== null && remaining > 0 && remaining <= WARNING_LEAD_MS

  const clockTarget = resolveClockTarget(clock, now)
  const canSchedule = !formDisabled && !pending && clockTarget !== null

  const summary = clockTarget
    ? `将于 ${formatTargetTime(clockTarget.at, now)} 关机。`
    : '请选择关机时刻。'

  const applyPreset = useCallback((minutes: number) => {
    setPreset(minutes)
    setClock(formatClockTime(presetTargetAt(Date.now(), minutes)))
  }, [])

  const openConfirm = useCallback(() => {
    if (locked || pending) return
    const target = resolveClockTarget(clock, Date.now())
    if (!target) {
      setError('请选择有效的关机时刻')
      return
    }
    setDraft({ scheduledAt: target.at, force: forceSupported ? force : false })
  }, [clock, force, forceSupported, locked, pending])

  const submit = useCallback(async () => {
    if (!draft || pending) return
    setPending(true)
    setError(null)
    try {
      setState(await invoke<ShutdownState>(SHUTDOWN_CHANNELS.schedule, draft))
      setDraft(null)
    } catch (cause) {
      setDraft(null)
      setError(messageOf(cause))
    } finally {
      setPending(false)
    }
  }, [draft, pending])

  const cancelTask = useCallback(async () => {
    if (pending || executing) return
    setPending(true)
    setError(null)
    try {
      setState(await invoke<ShutdownState>(SHUTDOWN_CHANNELS.cancel))
      setCancelOpen(false)
    } catch (cause) {
      setCancelOpen(false)
      setError(messageOf(cause))
    } finally {
      setPending(false)
    }
  }, [executing, pending])

  const postpone = useCallback(async () => {
    if (!task || pending || executing) return
    setPending(true)
    setError(null)
    try {
      setState(
        await invoke<ShutdownState>(SHUTDOWN_CHANNELS.schedule, {
          scheduledAt: presetTargetAt(Date.now(), POSTPONE_MINUTES),
          force: task.force,
        }),
      )
    } catch (cause) {
      setError(messageOf(cause))
    } finally {
      setPending(false)
    }
  }, [executing, pending, task])

  const openImmediateDialog = useCallback(() => {
    if (!task || pending || executing) return
    // 每次打开都从关闭状态开始，不继承任务里的 force 设置
    setImmediateForce(false)
    setImmediateOpen(true)
  }, [executing, pending, task])

  const startImmediate = useCallback(
    async (force: boolean) => {
      if (pending || executing) return
      setPending(true)
      setError(null)
      try {
        setState(
          await invoke<ShutdownState>(
            SHUTDOWN_CHANNELS.startImmediate,
            buildImmediateShutdownRequest(force, forceSupported),
          ),
        )
        setImmediateOpen(false)
      } catch (cause) {
        setImmediateOpen(false)
        setError(messageOf(cause))
      } finally {
        setPending(false)
      }
    },
    [executing, forceSupported, pending],
  )

  const dismissFailureNotice = useCallback(
    async (id: number) => {
      if (dismissingNoticeId !== null) return
      setDismissingNoticeId(id)
      setError(null)
      try {
        const next = await invoke<ShutdownState>(SHUTDOWN_CHANNELS.dismissFailureNotice, id)
        setDismissedNoticeIds((previous) => {
          if (previous.has(id)) return previous
          const updated = new Set(previous)
          updated.add(id)
          return updated
        })
        setState(next)
      } catch (cause) {
        setError(messageOf(cause))
      } finally {
        setDismissingNoticeId(null)
      }
    },
    [dismissingNoticeId],
  )

  const openFailureLog = useCallback(async () => {
    if (logPending) return
    setLogPending(true)
    setLogFeedback(null)
    try {
      const result = await invoke<OpenFailureLogResult>(SHUTDOWN_CHANNELS.openFailureLog)
      setLogFeedback(failureLogFeedback(result.status))
    } catch {
      setLogFeedback(failureLogFeedback('error'))
    } finally {
      setLogPending(false)
    }
  }, [logPending])

  return (
    <>
      <ToolPanel
        id="shutdown"
        title="定时关机"
        description="到点后自动关闭计算机；关机前 60 秒可取消或推迟。"
        icon={<PowerIcon size={16} />}
        badge={task ? <Badge variant="accent">已安排</Badge> : null}
        expanded={expanded}
        onToggle={onToggle}
      >
        <div className="flex flex-col gap-4 p-4">
          {unsupported ? (
            <Alert>
              <AlertDescription>当前平台暂不支持定时关机，仅支持 Windows 与 macOS。</AlertDescription>
            </Alert>
          ) : null}

          {visibleFailureNotice ? (
            <Alert
              variant="danger"
              className="flex-row flex-wrap items-center justify-between gap-2"
            >
              <span className="min-w-0">{failureNoticeMessage(visibleFailureNotice.kind)}</span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={dismissingNoticeId !== null}
                onClick={() => void dismissFailureNotice(visibleFailureNotice.id)}
              >
                关闭
              </Button>
            </Alert>
          ) : null}

          {error ? (
            <Alert variant="danger">
              <AlertTitle>操作失败</AlertTitle>
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}

          {gracefulError && !programsOpen ? (
            <Alert variant="danger">
              <AlertTitle>优雅关机设置失败</AlertTitle>
              <AlertDescription>{gracefulError}</AlertDescription>
            </Alert>
          ) : null}

          {warning ? (
            <Alert variant="warning">
              <AlertTitle>将在 {Math.ceil(remaining / 1000)} 秒后关机</AlertTitle>
              <AlertDescription>
                未保存的工作可能丢失；可立即取消，或推迟 {POSTPONE_MINUTES} 分钟。
              </AlertDescription>
            </Alert>
          ) : null}

          {task ? (
            <div className="flex flex-col gap-3 rounded-md border border-border bg-surface-muted px-4 py-3">
              <div className="flex items-baseline justify-between gap-4">
                <span className="text-sm text-fg-muted">距离关机</span>
                {expired ? (
                  <span className="text-sm font-medium text-fg">已到关机时刻</span>
                ) : (
                  <span className="xt-num font-mono text-2xl font-semibold tracking-tight text-fg">
                    {formatRemaining(remaining)}
                  </span>
                )}
              </div>
              <dl className="flex flex-col gap-1.5 border-t border-border pt-3 text-sm">
                <div className="flex items-center justify-between gap-4">
                  <dt className="text-fg-muted">关机时刻</dt>
                  <dd className="font-mono text-fg">{formatTargetTime(task.scheduledAt, now)}</dd>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <dt className="text-fg-muted">强制关闭未响应程序</dt>
                  <dd className="text-fg">{task.force ? '已开启' : '未开启'}</dd>
                </div>
                {gracefulSupported ? (
                  <div className="flex items-start justify-between gap-4">
                    <dt className="shrink-0 text-fg-muted">优雅关机</dt>
                    <dd role={executing ? 'status' : undefined} className="text-right text-fg">
                      {executing ? describeExecutingGraceful(graceful) : gracefulEnabledLabel(graceful)}
                    </dd>
                  </div>
                ) : null}
              </dl>
              <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
                {expired ? null : (
                  <Button
                    variant="outline"
                    disabled={pending || executing}
                    onClick={() => void postpone()}
                  >
                    推迟 {POSTPONE_MINUTES} 分钟
                  </Button>
                )}
                <Button
                  variant="outline"
                  disabled={pending || executing}
                  onClick={() => setCancelOpen(true)}
                >
                  取消定时关机
                </Button>
                <Button
                  className="ml-auto"
                  variant="danger"
                  disabled={!task || pending || executing}
                  onClick={openImmediateDialog}
                >
                  立即关机
                </Button>
                {pending ? (
                  <span role="status" className="text-xs text-fg-muted">
                    处理中…
                  </span>
                ) : null}
              </div>
            </div>
          ) : null}

          <div className="flex flex-col gap-2">
            <Label htmlFor="shutdown-clock">关机时刻</Label>
            <div className="flex flex-wrap items-center gap-2">
              <div
                role="radiogroup"
                aria-label="快速填充关机时刻"
                className="inline-flex items-center gap-1 rounded-md border border-border p-1"
              >
                {PRESET_MINUTES.map((minutes) => {
                  const selected = minutes === preset
                  return (
                    <button
                      key={minutes}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      disabled={formDisabled}
                      onClick={() => applyPreset(minutes)}
                      className={cn(
                        'h-7 rounded px-3 text-xs transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50',
                        selected ? 'bg-accent/10 text-fg' : 'text-fg-muted hover:text-fg',
                      )}
                    >
                      {minutes} 分钟后
                    </button>
                  )
                })}
              </div>
              <Input
                id="shutdown-clock"
                type="time"
                step={CLOCK_STEP_MINUTES * 60}
                value={clock}
                disabled={formDisabled}
                className="xt-num w-32 font-mono"
                onChange={(event) => {
                  setClock(event.target.value)
                  setPreset(null)
                }}
                onBlur={() => {
                  const normalized = normalizeClockTime(clock)
                  if (normalized) setClock(normalized)
                }}
              />
            </div>
          </div>

          <div className="flex items-center justify-between gap-4">
            <div className="flex min-w-0 flex-col gap-1">
              <Label htmlFor="shutdown-force">强制关闭未响应程序</Label>
              <span className="text-xs text-fg-muted">
                {forceSupported
                  ? '开启后即使有未保存的工作也会直接关机。'
                  : '仅 Windows 支持该选项。'}
              </span>
            </div>
            <Switch
              id="shutdown-force"
              checked={forceSupported ? force : false}
              disabled={formDisabled || !forceSupported}
              onCheckedChange={setForce}
            />
          </div>

          {gracefulSupported ? (
            <div className="flex items-center justify-between gap-4">
              <div className="flex min-w-0 flex-col gap-1">
                <Label htmlFor="shutdown-graceful">优雅关机</Label>
                <span className="text-xs text-fg-muted">
                  关机前执行受控程序的优雅行为，如挂起虚拟机。
                </span>
              </div>
              <div className="flex items-center gap-1">
                {gracefulEnabled ? (
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label="管理优雅关机程序"
                          disabled={graceful === null || executing}
                          onClick={() => setProgramsOpen(true)}
                        >
                          {primaryProgram?.iconDataUrl ? (
                            <img
                              src={primaryProgram.iconDataUrl}
                              alt=""
                              width={16}
                              height={16}
                              className="shrink-0"
                              aria-hidden="true"
                            />
                          ) : (
                            <DesktopIcon size={16} />
                          )}
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>管理优雅关机程序</TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                ) : null}
                <Switch
                  id="shutdown-graceful"
                  checked={gracefulEnabled}
                  disabled={gracefulControlsDisabled}
                  onCheckedChange={(checked) => void updateGraceful({ enabled: checked })}
                />
              </div>
            </div>
          ) : null}

          <div className="flex flex-col gap-2 border-t border-border pt-4">
            {locked ? (
              <p className="text-xs text-fg-muted">
                已有进行中的任务：请先取消或推迟，再安排新的关机时刻。
              </p>
            ) : (
              <p className="text-sm text-fg-muted">{summary}</p>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="danger" disabled={!canSchedule} onClick={openConfirm}>
                安排关机
              </Button>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-border px-4 py-2.5">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={logPending}
            onClick={() => void openFailureLog()}
          >
            <HistoryIcon size={16} className="shrink-0" />
            打开失败日志
          </Button>
          {logFeedback === 'empty' ? (
            <span role="status" className="text-xs text-fg-muted">
              {FAILURE_LOG_FEEDBACK_MESSAGES.empty}
            </span>
          ) : null}
          {logFeedback === 'error' ? (
            <span role="status" className="text-xs text-danger-text">
              {FAILURE_LOG_FEEDBACK_MESSAGES.error}
            </span>
          ) : null}
        </div>
      </ToolPanel>

      <ShutdownConfirmDialog
        open={draft !== null}
        scheduledAt={draft?.scheduledAt ?? 0}
        force={draft?.force ?? false}
        gracefulText={confirmGracefulText}
        pending={pending}
        onOpenChange={(open) => {
          if (!open) setDraft(null)
        }}
        onConfirm={() => void submit()}
      />

      <ImmediateShutdownDialog
        open={immediateOpen}
        onOpenChange={(open) => {
          if (pending) return
          setImmediateOpen(open)
        }}
        forceSupported={forceSupported}
        force={immediateForce}
        pending={pending}
        onForceChange={setImmediateForce}
        onConfirm={(force) => void startImmediate(force)}
      />

      {gracefulSupported ? (
        <GracefulProgramsDialog
          open={programsOpen}
          onOpenChange={(open) => {
            if (!executing) setProgramsOpen(open)
          }}
          state={graceful}
          pending={gracefulPending}
          locked={executing}
          error={gracefulError}
          onUpdate={(patch) => void updateGraceful(patch)}
        />
      ) : null}

      <CancelShutdownDialog
        open={cancelOpen}
        scheduledAt={task?.scheduledAt ?? 0}
        pending={pending}
        onOpenChange={(open) => {
          if (!pending) setCancelOpen(open)
        }}
        onConfirm={() => void cancelTask()}
      />
    </>
  )
}
