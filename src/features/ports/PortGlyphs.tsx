/**
 * 端口页面用到的小图标：与 `src/components/icons` 同一套规范
 * （24px 栅格、2px 线性、圆头端点、颜色跟随 currentColor）。
 */
import type { ReactNode } from 'react'
import type { PortState } from '@shared/ports-ipc'

export interface GlyphProps {
  className?: string
  size?: number
}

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
      className={className}
      aria-hidden="true"
    >
      {children}
    </svg>
  )
}

/** 进程占位图标：读不到进程图标时使用 */
export function ProcessPlaceholderIcon(props: GlyphProps) {
  return (
    <Glyph {...props}>
      <rect x="4" y="4" width="16" height="16" rx="3" />
      <path d="M8 9.5h8M8 14h5" />
    </Glyph>
  )
}

/** 监听态 */
export function ListenIcon(props: GlyphProps) {
  return (
    <Glyph {...props}>
      <circle cx="12" cy="12" r="2" />
      <path d="M7.8 16.2a6 6 0 0 1 0-8.4M16.2 7.8a6 6 0 0 1 0 8.4" />
    </Glyph>
  )
}

/** 已建立连接 */
export function EstablishedIcon(props: GlyphProps) {
  return (
    <Glyph {...props}>
      <path d="M4 8h13M14 5l3 3-3 3" />
      <path d="M20 16H7M10 19l-3-3 3-3" />
    </Glyph>
  )
}

/** 其他状态 */
export function OtherStateIcon(props: GlyphProps) {
  return (
    <Glyph {...props}>
      <circle cx="12" cy="12" r="8" />
      <path d="M8.5 12h7" />
    </Glyph>
  )
}

export function ConnectionStateIcon({ state, ...props }: GlyphProps & { state: PortState }) {
  if (state === 'LISTEN') return <ListenIcon {...props} />
  if (state === 'ESTABLISHED') return <EstablishedIcon {...props} />
  return <OtherStateIcon {...props} />
}

/** 警告：系统目录 / 未生效 */
export function WarningIcon(props: GlyphProps) {
  return (
    <Glyph {...props}>
      <path d="M12 4.5 21 19.5H3z" />
      <path d="M12 10v4M12 17h.01" />
    </Glyph>
  )
}

/** 提权 */
export function ElevationIcon(props: GlyphProps) {
  return (
    <Glyph {...props}>
      <path d="M12 20V5M6 11l6-6 6 6" />
    </Glyph>
  )
}

/** 受保护，不能结束 */
export function LockIcon(props: GlyphProps) {
  return (
    <Glyph {...props}>
      <rect x="5" y="11" width="14" height="9" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </Glyph>
  )
}

export function CheckIcon(props: GlyphProps) {
  return (
    <Glyph {...props}>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </Glyph>
  )
}

export function AlertIcon(props: GlyphProps) {
  return (
    <Glyph {...props}>
      <circle cx="12" cy="12" r="8" />
      <path d="M12 8v5M12 16h.01" />
    </Glyph>
  )
}

/** 扫描中：旋转动画在"减少动态效果"下停用 */
export function SpinnerIcon(props: GlyphProps) {
  return (
    <Glyph {...props}>
      <path d="M12 4a8 8 0 1 0 8 8" />
    </Glyph>
  )
}
