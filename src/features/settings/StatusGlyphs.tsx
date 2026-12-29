import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

interface GlyphProps {
  className?: string
  size?: number
}

/** 状态小图标：24px 栅格、2px 线性、圆头端点，颜色跟随 currentColor。 */
function Glyph({ className, size = 16, children }: GlyphProps & { children: ReactNode }) {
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
      className={cn('shrink-0', className)}
      aria-hidden="true"
    >
      {children}
    </svg>
  )
}

/** 权限级别图标：管理员为盾牌 + 对勾，普通权限为盾牌轮廓。 */
export function PrivilegeIcon({ elevated, className }: { elevated: boolean } & GlyphProps) {
  return (
    <Glyph className={cn(elevated ? 'text-success' : 'text-fg-muted', className)}>
      <path d="M12 3.5l7 2.5v5.5c0 4-2.8 7.2-7 9-4.2-1.8-7-5-7-9V6z" />
      {elevated ? <path d="M9 12l2.2 2.2L15 10.4" /> : null}
    </Glyph>
  )
}
