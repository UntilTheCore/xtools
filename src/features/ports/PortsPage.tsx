import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { APP_CHANNELS } from '@shared/app-ipc'
import {
  PORTS_CHANNELS,
  type KillOutcome,
  type PortProcess,
  type PortsKillTarget,
} from '@shared/ports-ipc'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { invoke, platform } from '@/lib/ipc'
import { ElevationBanner } from './ElevationBanner'
import { KillConfirmDialog } from './KillConfirmDialog'
import { KillFeedbackList } from './KillFeedbackList'
import { PortInputBar } from './PortInputBar'
import { WarningIcon } from './PortGlyphs'
import { ProcessList } from './ProcessList'
import {
  checkPortInput,
  killableProcesses,
  needsElevationBanner,
  needsGuardianHint,
  resolveElevation,
  toKillFeedbackList,
  type KillFeedback,
} from './ports-logic'
import { usePortsMotion } from './ports-motion'
import { useAppInfo } from './useAppInfo'
import { usePortScanner } from './usePortScanner'
import { useRecentPorts } from './useRecentPorts'

/** 停止输入 300ms 后自动扫描 */
const AUTO_SCAN_DELAY_MS = 300
const GUARDIAN_HINT = '若端口仍被占用，可能被守护进程（如 nodemon / pm2）重启'

function messageOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

/** 端口释放：输入端口 → 扫描占用进程 → 二次确认 → 温和终止 / 强制结束 → 提权引导。 */
export function PortsPage() {
  const [input, setInput] = useState('')
  const check = useMemo(() => checkPortInput(input), [input])
  const validPort = check.kind === 'valid' ? check.port : null

  const scanner = usePortScanner()
  const { ports: recentPorts, remember } = useRecentPorts()
  const appInfo = useAppInfo()
  const motionTokens = usePortsMotion()
  const { scan, reset, port: scannedPort, result, status, error } = scanner

  const [confirm, setConfirm] = useState<{ targets: PortProcess[]; all: boolean } | null>(null)
  const [killPending, setKillPending] = useState(false)
  const [killError, setKillError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<KillFeedback[]>([])
  const [guardianHint, setGuardianHint] = useState(false)
  const [relaunching, setRelaunching] = useState(false)

  const lastRequestedRef = useRef<number | null>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  /** 结束进程请求序号：只让最新一次请求写回反馈 / 提示 / 进行态 */
  const killRequestIdRef = useRef(0)

  const clearTimer = useCallback(() => {
    if (timerRef.current === null) return
    clearTimeout(timerRef.current)
    timerRef.current = null
  }, [])

  const clearOutcome = useCallback(() => {
    setFeedback([])
    setGuardianHint(false)
    setKillError(null)
  }, [])

  const scanPort = useCallback(
    async (port: number, options?: { keepFeedback?: boolean }) => {
      clearTimer()
      lastRequestedRef.current = port
      if (options?.keepFeedback !== true) clearOutcome()
      const next = await scan(port)
      if (next) remember(port)
      return next
    },
    [clearOutcome, clearTimer, remember, scan],
  )

  // 输入为空或非法时不扫描，并清掉上一次的结果
  useEffect(() => {
    if (validPort !== null) return
    clearTimer()
    lastRequestedRef.current = null
    clearOutcome()
    reset()
  }, [clearOutcome, clearTimer, reset, validPort])

  // 停止输入 300ms 后自动扫描
  useEffect(() => {
    if (validPort === null) return
    if (validPort === lastRequestedRef.current) return
    clearTimer()
    timerRef.current = setTimeout(() => {
      timerRef.current = null
      void scanPort(validPort)
    }, AUTO_SCAN_DELAY_MS)
    return clearTimer
  }, [clearTimer, scanPort, validPort])

  const scanNow = useCallback(() => {
    if (validPort === null) return
    void scanPort(validPort)
  }, [scanPort, validPort])

  const pickRecent = useCallback(
    (port: number) => {
      setInput(String(port))
      void scanPort(port)
    },
    [scanPort],
  )

  const runKill = useCallback(
    async (targets: PortsKillTarget[], options: { force: boolean; all: boolean }) => {
      if (targets.length === 0 || scannedPort === null) return
      const port = scannedPort
      killRequestIdRef.current += 1
      const requestId = killRequestIdRef.current
      setKillPending(true)
      setKillError(null)
      try {
        const outcomes = options.all
          ? await invoke<KillOutcome[]>(PORTS_CHANNELS.killAll, {
              port,
              targets,
              force: options.force,
            })
          : [
              await invoke<KillOutcome>(PORTS_CHANNELS.kill, {
                pid: targets[0].pid,
                name: targets[0].name,
                port,
                force: options.force,
              }),
            ]
        if (killRequestIdRef.current !== requestId) return
        setFeedback(toKillFeedbackList(outcomes))
        setConfirm(null)
        // 结束请求已完成：立即放开操作，反馈里的「强制结束」无需等待重扫即可点击
        setKillPending(false)
        const rescanned = await scanPort(port, { keepFeedback: true })
        if (killRequestIdRef.current !== requestId) return
        setGuardianHint(needsGuardianHint(outcomes, rescanned?.processes ?? []))
      } catch (cause) {
        if (killRequestIdRef.current !== requestId) return
        setConfirm(null)
        setKillError(messageOf(cause))
      } finally {
        if (killRequestIdRef.current === requestId) setKillPending(false)
      }
    },
    [scanPort, scannedPort],
  )

  const confirmKill = useCallback(() => {
    if (!confirm) return
    void runKill(
      confirm.targets.map((target) => ({ pid: target.pid, name: target.name })),
      { force: false, all: confirm.all },
    )
  }, [confirm, runKill])

  const forceKill = useCallback(
    (item: KillFeedback) => {
      void runKill([{ pid: item.pid, name: item.name }], { force: true, all: false })
    },
    [runKill],
  )

  const requestKillAll = useCallback(() => {
    if (!result) return
    const targets = killableProcesses(result.processes)
    if (targets.length > 0) setConfirm({ targets, all: true })
  }, [result])

  const dismissFeedback = useCallback(() => {
    // 丢弃仍在进行的重扫写回，避免关闭后提示又出现
    killRequestIdRef.current += 1
    clearOutcome()
  }, [clearOutcome])

  const relaunchAsAdmin = useCallback(async () => {
    setRelaunching(true)
    try {
      await invoke(APP_CHANNELS.relaunchAsAdmin)
    } catch (cause) {
      setRelaunching(false)
      setKillError(messageOf(cause))
    }
  }, [])

  // 首次扫描前以 AppInfo 为准，扫描完成后由扫描结果刷新
  const elevation = resolveElevation(result?.elevation, appInfo)
  const bannerPlatform = elevation?.platform ?? platform

  return (
    <div className="flex flex-col gap-4">
      <PortInputBar
        value={input}
        check={check}
        recentPorts={recentPorts}
        scanning={status === 'scanning'}
        onChange={setInput}
        onScan={scanNow}
        onPickRecent={pickRecent}
      />

      {needsElevationBanner(feedback) ? (
        <ElevationBanner
          elevated={elevation?.elevated ?? null}
          platform={bannerPlatform}
          canRelaunchAsAdmin={elevation?.canRelaunchAsAdmin ?? bannerPlatform === 'win32'}
          relaunching={relaunching}
          onRelaunch={() => void relaunchAsAdmin()}
        />
      ) : null}

      {killError ? (
        <Alert variant="danger">
          <AlertTitle>结束进程失败</AlertTitle>
          <AlertDescription>{killError}</AlertDescription>
        </Alert>
      ) : null}

      <KillFeedbackList
        feedback={feedback}
        pending={killPending}
        motion={motionTokens}
        onForce={forceKill}
        onDismiss={dismissFeedback}
      />

      {guardianHint ? (
        <p className="flex items-center gap-1.5 text-xs text-fg-muted">
          <WarningIcon size={12} className="shrink-0" />
          {GUARDIAN_HINT}
        </p>
      ) : null}

      <ProcessList
        status={status}
        port={scannedPort}
        result={result}
        error={error}
        pending={killPending}
        motion={motionTokens}
        onRequestKill={(process) => setConfirm({ targets: [process], all: false })}
        onRequestKillAll={requestKillAll}
      />

      <KillConfirmDialog
        open={confirm !== null}
        port={scannedPort}
        targets={confirm?.targets ?? []}
        all={confirm?.all ?? false}
        pending={killPending}
        motion={motionTokens}
        onOpenChange={(open) => {
          if (!open) setConfirm(null)
        }}
        onConfirm={confirmKill}
      />
    </div>
  )
}
