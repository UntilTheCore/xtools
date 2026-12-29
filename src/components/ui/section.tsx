import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

export interface SectionProps {
  /** 分区标题，短名词 */
  title: string
  /** 一行说明（可选） */
  description?: ReactNode
  /** 右侧的操作按钮或状态 */
  actions?: ReactNode
  /** 正文是否渲染；折叠时标题行仍保留，下方不出现空的分割线 */
  collapsed?: boolean
  children: ReactNode
  className?: string
  bodyClassName?: string
  'data-testid'?: string
}

/**
 * 任务面板外壳：所有页面共用的「分区」。
 * 标题行（标题 + 说明 + 右侧操作）固定在上方，正文与标题之间以 1px 分割线隔开。
 */
export function Section({
  title,
  description,
  actions,
  collapsed = false,
  children,
  className,
  bodyClassName,
  'data-testid': testId,
}: SectionProps) {
  return (
    <section
      data-testid={testId}
      className={cn('overflow-hidden rounded-lg border border-border bg-surface', className)}
    >
      <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-4 py-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h2 className="text-sm font-semibold text-fg">{title}</h2>
          {description ? <p className="text-xs leading-5 text-fg-muted">{description}</p> : null}
        </div>
        {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
      </header>
      {collapsed ? null : (
        <div className={cn('border-t border-border px-4 py-3', bodyClassName)}>{children}</div>
      )}
    </section>
  )
}
