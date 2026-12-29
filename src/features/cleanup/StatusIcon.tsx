import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { itemStatusLabel, type UiItemStatus } from './cleanup-model'

const STATUS_TONE: Readonly<Record<UiItemStatus, string>> = {
  pending: 'text-fg-muted',
  scanning: 'text-accent-text',
  deleting: 'text-accent-text',
  done: 'text-success',
  partial: 'text-warning',
  failed: 'text-danger',
  cancelled: 'text-fg-muted',
  skipped: 'text-fg-muted',
}

function Glyph({
  size,
  className,
  children,
}: {
  size: number
  className?: string
  children: ReactNode
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      {children}
    </svg>
  )
}

export interface StatusIconProps {
  status: UiItemStatus
  /** 开启"减少动态效果"时不做旋转 */
  reducedMotion?: boolean
  size?: number
  className?: string
}

/** 逐项状态图标：24px 栅格、2px 线性、圆头端点，颜色跟随状态。 */
export function StatusIcon({ status, reducedMotion = false, size = 16, className }: StatusIconProps) {
  const spinning = (status === 'scanning' || status === 'deleting') && !reducedMotion
  const tone = cn(STATUS_TONE[status], spinning && 'animate-spin', className)

  switch (status) {
    case 'scanning':
    case 'deleting':
      return (
        <Glyph size={size} className={tone}>
          <path d="M12 4a8 8 0 1 1-8 8" />
        </Glyph>
      )
    case 'done':
      return (
        <Glyph size={size} className={tone}>
          <circle cx="12" cy="12" r="8" />
          <path d="M8.6 12.4l2.4 2.4 4.6-5.2" />
        </Glyph>
      )
    case 'partial':
      return (
        <Glyph size={size} className={tone}>
          <circle cx="12" cy="12" r="8" />
          <path d="M12 4a8 8 0 0 0 0 16z" fill="currentColor" stroke="none" />
        </Glyph>
      )
    case 'failed':
      return (
        <Glyph size={size} className={tone}>
          <circle cx="12" cy="12" r="8" />
          <path d="M9.5 9.5l5 5M14.5 9.5l-5 5" />
        </Glyph>
      )
    case 'cancelled':
      return (
        <Glyph size={size} className={tone}>
          <circle cx="12" cy="12" r="8" />
          <path d="M6.4 6.4l11.2 11.2" />
        </Glyph>
      )
    case 'skipped':
      return (
        <Glyph size={size} className={tone}>
          <circle cx="12" cy="12" r="8" />
          <path d="M8 12h8" />
        </Glyph>
      )
    default:
      return (
        <Glyph size={size} className={tone}>
          <circle cx="12" cy="12" r="8" />
        </Glyph>
      )
  }
}

/** 状态 = 小图标 + 文字（不使用整块色底）。 */
export function StatusTag({ status, reducedMotion, className }: Omit<StatusIconProps, 'size'>) {
  return (
    <span className={cn('inline-flex shrink-0 items-center gap-1.5 text-xs', className)}>
      <StatusIcon status={status} reducedMotion={reducedMotion} />
      {itemStatusLabel(status)}
    </span>
  )
}
