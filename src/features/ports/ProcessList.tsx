import { AnimatePresence, motion } from 'motion/react'
import type { PortProcess, PortsScanResult } from '@shared/ports-ipc'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { AlertIcon, CheckIcon, SpinnerIcon } from './PortGlyphs'
import { ProcessRow } from './ProcessRow'
import { killableProcesses } from './ports-logic'
import type { PortsMotion } from './ports-motion'
import type { ScanStatus } from './usePortScanner'

export interface ProcessListProps {
  status: ScanStatus
  port: number | null
  result: PortsScanResult | null
  error: string | null
  /** 正在结束进程 */
  pending: boolean
  motion: PortsMotion
  onRequestKill: (process: PortProcess) => void
  onRequestKillAll: () => void
}

/** 扫描结果区：按 PID 聚合的进程列表、空状态、加载态与提示。 */
export function ProcessList({
  status,
  port,
  result,
  error,
  pending,
  motion: motionTokens,
  onRequestKill,
  onRequestKillAll,
}: ProcessListProps) {
  const processes = result?.processes ?? []
  const killable = killableProcesses(processes)
  const warnings = result?.warnings ?? []

  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        {port !== null ? (
          <h2 className="flex items-baseline gap-2 text-sm font-medium text-fg">
            端口 <span className="xt-num font-mono text-base">{port}</span>
          </h2>
        ) : (
          <h2 className="text-sm font-medium text-fg">占用进程</h2>
        )}
        {status === 'ready' ? (
          <span className="xt-num text-xs text-fg-muted">
            {processes.length} 个占用进程 · {killable.length} 个可结束
          </span>
        ) : null}
        <Button
          className="ml-auto"
          size="sm"
          variant="outline"
          disabled={killable.length === 0 || pending || status === 'scanning'}
          onClick={onRequestKillAll}
        >
          全部解除
        </Button>
      </div>

      {warnings.length > 0 ? (
        <ul className="flex flex-col gap-1 text-xs text-fg-muted">
          {warnings.map((warning, index) => (
            <li key={`${index}-${warning}`} className="flex items-start gap-1.5">
              <AlertIcon size={12} className="mt-0.5 shrink-0" />
              <span>{warning}</span>
            </li>
          ))}
        </ul>
      ) : null}

      {status === 'idle' ? (
        <div className="rounded-lg border border-border bg-surface px-4 py-6 text-sm text-fg-muted">
          输入端口号后自动扫描占用进程
        </div>
      ) : null}

      {status === 'scanning' ? (
        <div
          role="status"
          className="flex items-center gap-2 rounded-lg border border-border bg-surface px-4 py-6 text-sm text-fg-muted"
        >
          <SpinnerIcon size={14} className="animate-spin motion-reduce:animate-none" />
          <span>正在扫描端口 {port}…</span>
        </div>
      ) : null}

      {status === 'error' ? (
        <Alert variant="danger">
          <AlertTitle>扫描失败</AlertTitle>
          <AlertDescription>{error ?? '未知错误'}</AlertDescription>
        </Alert>
      ) : null}

      {status === 'ready' && processes.length === 0 ? (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: motionTokens.base, ease: motionTokens.ease }}
          className="flex items-center gap-2 rounded-lg border border-border bg-surface px-4 py-6 text-sm text-fg-muted"
        >
          <CheckIcon size={14} className="shrink-0" />
          <span>该端口未被占用</span>
        </motion.div>
      ) : null}

      {status === 'ready' && processes.length > 0 ? (
        <div className="overflow-hidden rounded-lg border border-border bg-surface">
          <div className="flex items-center gap-3 border-b border-border bg-surface-muted/60 px-4 py-1.5 text-[11px] text-fg-muted">
            <span className="min-w-0 flex-1">进程</span>
            <span className="w-20 shrink-0 text-right">PID</span>
            <span className="w-20 shrink-0 text-right">操作</span>
          </div>
          <div className="divide-y divide-border">
            <AnimatePresence initial={false}>
              {processes.map((process) => (
                <motion.div
                  key={process.pid}
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: motionTokens.base, ease: motionTokens.ease }}
                >
                  <ProcessRow process={process} pending={pending} onRequestKill={onRequestKill} />
                </motion.div>
              ))}
            </AnimatePresence>
          </div>
        </div>
      ) : null}
    </section>
  )
}
