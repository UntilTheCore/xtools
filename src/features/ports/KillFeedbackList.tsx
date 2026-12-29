import { AnimatePresence, motion } from 'motion/react'
import { Button } from '@/components/ui/button'
import {
  AlertIcon,
  CheckIcon,
  ElevationIcon,
  LockIcon,
  WarningIcon,
} from './PortGlyphs'
import type { KillFeedback } from './ports-logic'
import type { PortsMotion } from './ports-motion'

export interface KillFeedbackListProps {
  feedback: KillFeedback[]
  pending: boolean
  motion: PortsMotion
  /** 温和终止未生效时重新以 force 发送 */
  onForce: (item: KillFeedback) => void
  onDismiss: () => void
}

function FeedbackIcon({ item }: { item: KillFeedback }) {
  if (item.kind === 'terminated') return <CheckIcon size={14} className="shrink-0 text-success" />
  if (item.kind === 'still-running') return <WarningIcon size={14} className="shrink-0 text-warning" />
  if (item.kind === 'needs-elevation') return <ElevationIcon size={14} className="shrink-0 text-warning" />
  if (item.kind === 'blocked') return <LockIcon size={14} className="shrink-0 text-fg-muted" />
  return <AlertIcon size={14} className="shrink-0 text-danger" />
}

/** 结束进程后的逐条结果：成功 / 仍运行（可强制结束）/ 需提权 / 受保护 / 失败。 */
export function KillFeedbackList({
  feedback,
  pending,
  motion: motionTokens,
  onForce,
  onDismiss,
}: KillFeedbackListProps) {
  if (feedback.length === 0) return null

  const done = feedback.filter((item) => item.kind === 'terminated').length

  return (
    <section className="overflow-hidden rounded-lg border border-border bg-surface">
      <div className="flex items-center gap-3 border-b border-border px-4 py-2">
        <span className="text-sm font-medium text-fg">结束结果</span>
        <span className="xt-num text-xs text-fg-muted">
          {done} / {feedback.length} 个已退出
        </span>
        <Button className="ml-auto" size="sm" variant="ghost" disabled={pending} onClick={onDismiss}>
          关闭
        </Button>
      </div>
      <ul className="flex flex-col divide-y divide-border">
        <AnimatePresence initial={false}>
          {feedback.map((item) => (
            <motion.li
              key={`${item.pid}-${item.kind}`}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: motionTokens.base, ease: motionTokens.ease }}
              className="flex flex-wrap items-center gap-2 px-4 py-2 text-sm"
            >
              <FeedbackIcon item={item} />
              <span className="text-fg">{item.name}</span>
              <span className="xt-num font-mono text-xs text-fg-muted">PID {item.pid}</span>
              <span className="text-fg-muted">{item.message}</span>
              {item.canForce ? (
                <Button
                  className="ml-auto"
                  size="sm"
                  variant="outline"
                  disabled={pending}
                  onClick={() => onForce(item)}
                >
                  强制结束
                </Button>
              ) : null}
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>
    </section>
  )
}
