import { useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import type { AbnormalReason } from '@shared/cleanup-ipc'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Section } from '@/components/ui/section'
import { formatCount } from '@/lib/format'
import { cn } from '@/lib/utils'
import { abnormalReasonLabel, abnormalReasonLabels, type MatchRow } from './cleanup-model'
import { listItemMotion } from './motion'

export interface AbnormalPanelProps {
  rows: MatchRow[]
  setReasons: AbnormalReason[]
  setAcknowledged: boolean
  onAcknowledgeSet: () => void
  onExclude: (path: string) => void
  onInclude: (path: string) => void
  onAcknowledge: (path: string) => void
  onUnacknowledge: (path: string) => void
  disabled: boolean
  reducedMotion: boolean
}

/** 异常优先：未处理 → 已确认 → 正常 → 已排除；同级保持扫描顺序。 */
function sortRows(rows: readonly MatchRow[]): MatchRow[] {
  const rank = (row: MatchRow): number => {
    if (row.unresolved) return 0
    if (row.abnormal && row.acknowledged) return 1
    if (!row.abnormal) return 2
    return 3
  }
  return [...rows].sort((a, b) => rank(a) - rank(b))
}

/** 匹配目录列表：列出全部命中项，异常项需逐条排除或确认。 */
export function AbnormalPanel({
  rows,
  setReasons,
  setAcknowledged,
  onAcknowledgeSet,
  onExclude,
  onInclude,
  onAcknowledge,
  onUnacknowledge,
  disabled,
  reducedMotion,
}: AbnormalPanelProps) {
  const [showAll, setShowAll] = useState(false)
  const unresolved =
    rows.filter((row) => row.unresolved).length +
    (setReasons.length > 0 && !setAcknowledged ? 1 : 0)
  const sorted = sortRows(rows)
  const visible = showAll ? sorted : sorted.slice(0, 20)
  const hidden = rows.length - visible.length
  const abnormalCount = rows.filter((row) => row.abnormal).length

  return (
    <Section
      title="匹配目录"
      description={
        <>
          共 {formatCount(rows.length)} 个命中目录
          {abnormalCount > 0 ? `，其中 ${formatCount(abnormalCount)} 个异常` : ''}
          {unresolved > 0 ? `，${formatCount(unresolved)} 项待处理` : '，无待处理的异常路径'}
          。命中目录不预扫内容，直接作为删除目标。
        </>
      }
      actions={
        rows.length > 20 ? (
          <Button variant="ghost" size="sm" onClick={() => setShowAll((value) => !value)}>
            {showAll ? '收起列表' : `展开全部 ${formatCount(rows.length)} 项`}
          </Button>
        ) : undefined
      }
      bodyClassName="flex flex-col gap-3"
    >
      {setReasons.length > 0 ? (
        <Alert variant={setAcknowledged ? 'default' : 'warning'}>
          <AlertTitle>集合级异常</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex flex-wrap items-center gap-2">
              {abnormalReasonLabels(setReasons).map((label) => (
                <Badge key={label} variant="warning">
                  {label}
                </Badge>
              ))}
              <span>命中数量超过阈值，请确认后再执行。</span>
            </span>
            {setAcknowledged ? (
              <Badge variant="success">已确认</Badge>
            ) : (
              <Button size="sm" onClick={onAcknowledgeSet} disabled={disabled}>
                确认集合级异常
              </Button>
            )}
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="overflow-hidden rounded-md border border-border">
        <div className="hidden items-center gap-3 border-b border-border bg-surface-muted/60 px-3 py-1.5 text-[11px] text-fg-muted sm:flex">
          <span className="min-w-0 flex-1">路径</span>
          <span className="w-20 shrink-0 text-right">层级</span>
          <span className="w-40 shrink-0 border-l border-border pl-3">标记</span>
          <span className="w-32 shrink-0 text-right">操作</span>
        </div>
        <ul className="xt-scroll flex max-h-96 flex-col divide-y divide-border overflow-auto">
          <AnimatePresence initial={false}>
            {visible.map((row) => (
              <motion.li
                key={row.path}
                layout={!reducedMotion}
                {...listItemMotion(reducedMotion)}
                className={cn(
                  'flex flex-col gap-2 px-3 py-2 sm:flex-row sm:items-start',
                  row.unresolved && 'bg-warning/5',
                  row.excluded && 'opacity-60',
                )}
              >
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="truncate font-mono text-xs text-fg" title={row.path}>
                    {row.path}
                  </span>
                  {row.reasons.length > 0 ? (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {row.reasons.map((reason) => (
                        <Badge key={reason} variant="warning">
                          {abnormalReasonLabel(reason)}
                        </Badge>
                      ))}
                    </div>
                  ) : null}
                </div>
                <span className="xt-num shrink-0 font-mono text-xs text-fg-muted sm:w-20 sm:text-right">
                  第 {row.depth} 层
                </span>
                <div className="flex shrink-0 flex-wrap items-center gap-1.5 sm:w-40 sm:border-l sm:border-border sm:pl-3">
                  {row.isRootItself ? <Badge variant="accent">根目录本身</Badge> : null}
                  {row.excluded ? <Badge variant="default">已排除</Badge> : null}
                  {row.acknowledged ? <Badge variant="success">已确认</Badge> : null}
                  {!row.abnormal && !row.isRootItself ? (
                    <span className="text-xs text-fg-muted">正常</span>
                  ) : null}
                </div>
                <div className="flex shrink-0 items-center gap-1 sm:w-32 sm:justify-end">
                  {row.abnormal ? (
                    row.excluded ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => onInclude(row.path)}
                        disabled={disabled}
                      >
                        恢复
                      </Button>
                    ) : (
                      <>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => onExclude(row.path)}
                          disabled={disabled}
                        >
                          排除
                        </Button>
                        {row.acknowledged ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => onUnacknowledge(row.path)}
                            disabled={disabled}
                          >
                            撤销确认
                          </Button>
                        ) : (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => onAcknowledge(row.path)}
                            disabled={disabled}
                          >
                            确认
                          </Button>
                        )}
                      </>
                    )
                  ) : null}
                </div>
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      </div>

      {hidden > 0 ? (
        <p className="text-xs text-fg-muted">
          仅显示前 20 项，另有 {formatCount(hidden)} 项未展开。
        </p>
      ) : null}
    </Section>
  )
}
