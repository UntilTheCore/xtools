import { useMemo, type ReactNode } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { ChevronDownIcon } from '@/components/icons'
import { Button } from '@/components/ui/button'

const FALLBACK_DURATION_SECONDS = 0.2

/** 面板展开 / 收起动效：时长取自 `--xt-duration-base`，减少动态效果时归零 */
function usePanelMotion(): { duration: number; ease: 'easeOut' } {
  const reduced = useReducedMotion() === true

  return useMemo(() => {
    if (reduced) return { duration: 0, ease: 'easeOut' as const }
    const raw =
      typeof document === 'undefined'
        ? ''
        : getComputedStyle(document.documentElement).getPropertyValue('--xt-duration-base')
    const ms = Number.parseFloat(raw)
    return {
      duration: Number.isFinite(ms) && ms >= 0 ? ms / 1000 : FALLBACK_DURATION_SECONDS,
      ease: 'easeOut' as const,
    }
  }, [reduced])
}

export interface ToolPanelProps {
  /** 面板唯一标识，用于生成 aria-controls 关联的内容 id */
  id: string
  title: string
  description?: string
  icon?: ReactNode
  /** 标题右侧的状态徽标（折叠时也可见） */
  badge?: ReactNode
  expanded: boolean
  onToggle: () => void
  children: ReactNode
}

/** 系统工具功能面板：标题栏 + 右侧箭头按钮，点击后以动画展开 / 收起内容。 */
export function ToolPanel({
  id,
  title,
  description,
  icon,
  badge,
  expanded,
  onToggle,
  children,
}: ToolPanelProps) {
  const panelId = `tool-panel-${id}`
  const transition = usePanelMotion()

  return (
    <section className="overflow-hidden rounded-lg border border-border bg-surface">
      <div className="flex items-start justify-between gap-4 px-4 py-3">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <div className="flex items-center gap-2">
            {icon ? <span className="flex shrink-0 items-center text-fg-muted">{icon}</span> : null}
            <h2 className="text-sm font-semibold text-fg">{title}</h2>
            {badge}
          </div>
          {description ? (
            <p className="text-xs leading-5 text-fg-muted">{description}</p>
          ) : null}
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={expanded ? `收起${title}` : `展开${title}`}
          aria-expanded={expanded}
          aria-controls={panelId}
          onClick={onToggle}
          className="shrink-0"
        >
          <motion.span
            className="flex"
            animate={{ rotate: expanded ? 180 : 0 }}
            transition={transition}
          >
            <ChevronDownIcon size={16} />
          </motion.span>
        </Button>
      </div>

      <div id={panelId}>
        <AnimatePresence initial={false}>
          {expanded ? (
            <motion.div
              key="content"
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={transition}
              className="overflow-hidden"
            >
              <div className="border-t border-border">{children}</div>
            </motion.div>
          ) : null}
        </AnimatePresence>
      </div>
    </section>
  )
}
