import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { motion } from 'motion/react'
import { AUDIT_CHANNELS, type AuditEntry, type AuditResult } from '@shared/audit-ipc'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { ScrollArea } from '@/components/ui/scroll-area'
import { invoke } from '@/lib/ipc'
import { cn } from '@/lib/utils'
import { AUDIT_READ_LIMIT, toAuditRows } from './auditFormat'
import { DURATION, duration } from './motion'
import { usePrefersReducedMotion } from './usePrefersReducedMotion'

const RESULT_TONE: Record<AuditResult, string> = {
  success: 'text-success',
  partial: 'text-warning',
  failed: 'text-danger',
  cancelled: 'text-fg-muted',
}

/** 审计结果图标：成功 / 部分完成 / 失败 / 已取消。 */
function AuditResultIcon({ result }: { result: AuditResult }) {
  return (
    <svg
      width={16}
      height={16}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cn('shrink-0', RESULT_TONE[result])}
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="8" />
      {result === 'success' ? <path d="M8.5 12.5l2.5 2.5 4.5-5.5" /> : null}
      {result === 'partial' ? <path d="M12 8v4.5M12 16h.01" /> : null}
      {result === 'failed' ? <path d="M9.5 9.5l5 5M14.5 9.5l-5 5" /> : null}
      {result === 'cancelled' ? <path d="M6.5 17.5l11-11" /> : null}
    </svg>
  )
}

export interface AuditLogDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

/** 审计日志弹窗：打开时读取最新删除记录，支持刷新与就地二次确认清空。 */
export function AuditLogDialog({ open, onOpenChange }: AuditLogDialogProps) {
  const [entries, setEntries] = useState<AuditEntry[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [clearArmed, setClearArmed] = useState(false)
  const [clearing, setClearing] = useState(false)
  const requestId = useRef(0)
  const reduced = usePrefersReducedMotion()
  const rows = useMemo(() => toAuditRows(entries), [entries])

  const load = useCallback(() => {
    const id = ++requestId.current
    setLoading(true)
    invoke<AuditEntry[]>(AUDIT_CHANNELS.read, AUDIT_READ_LIMIT)
      .then((next) => {
        if (requestId.current !== id) return
        setEntries(next)
        setError(null)
      })
      .catch(() => {
        if (requestId.current === id) setError('读取审计日志失败')
      })
      .finally(() => {
        if (requestId.current === id) setLoading(false)
      })
  }, [])

  useEffect(() => {
    if (open) {
      setError(null)
      setClearArmed(false)
      load()
      return
    }
    // 关闭后重置，下次打开重新加载
    requestId.current += 1
    setEntries([])
    setLoading(false)
    setError(null)
    setClearArmed(false)
    setClearing(false)
  }, [open, load])

  const clear = async () => {
    const id = requestId.current
    setClearing(true)
    try {
      await invoke(AUDIT_CHANNELS.clear)
      if (requestId.current !== id) return
      setEntries([])
      setError(null)
      setClearArmed(false)
    } catch {
      if (requestId.current === id) {
        setError('清空审计日志失败')
        setClearArmed(false)
      }
    } finally {
      if (requestId.current === id) setClearing(false)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!clearing) onOpenChange(next)
      }}
    >
      <DialogContent className="max-w-4xl" data-testid="audit-log-dialog">
        <motion.div
          initial={reduced ? { opacity: 1 } : { opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: duration(reduced, DURATION.base), ease: 'easeOut' }}
          className="flex flex-col gap-4"
        >
          <DialogHeader>
            <DialogTitle>审计日志</DialogTitle>
            <DialogDescription>
              记录每次删除操作，按时间倒序显示最新 {AUDIT_READ_LIMIT} 条。
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-2">
            {error ? <p className="text-xs text-danger">{error}</p> : null}

            {loading && rows.length === 0 ? (
              <p className="text-sm text-fg-muted">正在读取审计日志…</p>
            ) : null}

            {!loading && rows.length === 0 ? (
              <p className="text-sm text-fg-muted">暂无操作记录。</p>
            ) : null}

            {rows.length > 0 ? (
              <ScrollArea className="max-h-[420px] rounded-md border border-border">
                <table className="w-full table-fixed border-collapse text-sm">
                  <thead className="sticky top-0 z-10 bg-surface">
                    <tr className="border-b border-border text-left text-[11px] text-fg-muted">
                      <th className="w-36 px-3 py-2 font-medium sm:w-44">时间</th>
                      <th className="hidden w-16 px-3 py-2 font-medium sm:table-cell">类型</th>
                      <th className="px-3 py-2 font-medium">目标</th>
                      <th className="w-20 px-3 py-2 text-right font-medium sm:w-24">大小</th>
                      <th className="w-24 px-3 py-2 font-medium sm:w-28">结果</th>
                      <th className="w-16 px-3 py-2 text-right font-medium sm:w-20">方式</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => (
                      <tr key={row.key} className="border-b border-border last:border-b-0">
                        <td className="xt-num px-3 py-2 font-mono text-xs whitespace-nowrap text-fg-muted">
                          {row.time}
                        </td>
                        <td className="hidden px-3 py-2 text-xs text-fg sm:table-cell">删除</td>
                        <td className="px-3 py-2 font-mono text-xs text-fg">
                          <span className="block truncate" title={row.target}>
                            {row.target}
                          </span>
                        </td>
                        <td className="xt-num px-3 py-2 text-right font-mono text-xs whitespace-nowrap text-fg">
                          {row.size}
                        </td>
                        <td className="px-3 py-2">
                          <span className="flex items-center gap-1.5 text-xs text-fg">
                            <AuditResultIcon result={row.result} />
                            {row.resultLabel}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-right text-xs text-fg-muted">{row.permanent}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </ScrollArea>
            ) : null}
          </div>

          <DialogFooter className="mt-0 justify-between">
            <div className="flex items-center gap-2">
              {clearArmed ? (
                <>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setClearArmed(false)}
                    disabled={clearing}
                  >
                    取消
                  </Button>
                  <Button
                    type="button"
                    variant="danger"
                    size="sm"
                    onClick={clear}
                    disabled={clearing}
                  >
                    {clearing ? '清空中…' : '确认清空'}
                  </Button>
                </>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setClearArmed(true)}
                  disabled={entries.length === 0 || loading}
                >
                  清空日志
                </Button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" size="sm" onClick={load} disabled={loading}>
                刷新
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={() => onOpenChange(false)}>
                关闭
              </Button>
            </div>
          </DialogFooter>
        </motion.div>
      </DialogContent>
    </Dialog>
  )
}
