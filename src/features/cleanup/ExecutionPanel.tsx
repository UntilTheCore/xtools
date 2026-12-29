import { AnimatePresence, motion } from 'motion/react'
import { Button } from '@/components/ui/button'
import { Section } from '@/components/ui/section'
import { formatBytes, formatCount } from '@/lib/format'
import { describeProgressSummary, type ProgressSummary } from './cleanup-model'
import { fadeMotion, listItemMotion } from './motion'
import { RippleProgress } from './RippleProgress'
import { StatusTag } from './StatusIcon'
import type { ExecItem, FlowPhase } from './useCleanupFlow'

export interface ExecutionPanelProps {
  items: ExecItem[]
  phase: FlowPhase
  progress: ProgressSummary
  onCancel: () => void
  reducedMotion: boolean
}

/** 执行态：逐项状态、处理中条目的水波纹进度与取消。 */
export function ExecutionPanel({
  items,
  phase,
  progress,
  onCancel,
  reducedMotion,
}: ExecutionPanelProps) {
  const running = phase === 'running'
  const finished = items.filter(
    (item) => item.status !== 'pending' && item.status !== 'deleting',
  ).length

  const description = running
    ? `${describeProgressSummary(progress)}；取消后已删除的内容不会回滚。`
    : `已完成 ${formatCount(finished)} / ${formatCount(items.length)} 项`

  return (
    <Section
      title="执行状态"
      description={description}
      actions={
        running ? (
          <Button variant="outline" size="sm" onClick={onCancel}>
            取消执行
          </Button>
        ) : undefined
      }
      bodyClassName="p-0"
    >
      <ul className="xt-scroll flex max-h-80 flex-col divide-y divide-border overflow-auto">
        <AnimatePresence initial={false}>
          {items.map((item) => {
            const deleting = item.status === 'deleting'
            return (
              <motion.li
                key={item.path}
                layout={!reducedMotion}
                {...listItemMotion(reducedMotion)}
                className="flex flex-col gap-1.5 px-4 py-2"
              >
                <div className="flex items-center gap-3">
                  <span
                    className="min-w-0 flex-1 truncate font-mono text-xs text-fg"
                    title={item.path}
                  >
                    {item.path}
                  </span>
                  <AnimatePresence mode="wait" initial={false}>
                    <motion.span key={item.status} {...fadeMotion(reducedMotion)}>
                      <StatusTag status={item.status} reducedMotion={reducedMotion} />
                    </motion.span>
                  </AnimatePresence>
                </div>

                {deleting ? (
                  <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-3 sm:pl-[0.25rem]">
                    <RippleProgress
                      className="w-full sm:flex-1"
                      percent={progress.percent}
                      active
                      reducedMotion={reducedMotion}
                      aria-label="删除进度"
                    />
                    <span className="xt-num font-mono text-xs text-fg-muted sm:shrink-0">
                      已处理 {formatCount(item.processed)} 个文件 · 已释放{' '}
                      {formatBytes(item.releasedBytes)}
                    </span>
                  </div>
                ) : null}
              </motion.li>
            )
          })}
        </AnimatePresence>
      </ul>
    </Section>
  )
}
