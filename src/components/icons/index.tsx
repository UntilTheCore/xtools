import type { ReactNode } from 'react'

export interface IconProps {
  className?: string
  size?: number
}

/** 功能图标：24px 栅格、2px 线性、圆头端点，颜色跟随 currentColor（随主题前景色变化）。 */
function Glyph({ className, size = 24, children }: IconProps & { children: ReactNode }) {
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

/** 应用标志：概念 B「切口 X」，固定配色，不随主题变化。 */
export function AppLogo({ className, size = 24 }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 96 96"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <rect x="4" y="4" width="88" height="88" rx="20" fill="#141517" />
      <line
        x1="30"
        y1="30"
        x2="66"
        y2="66"
        stroke="#FFFFFF"
        strokeWidth={12}
        strokeLinecap="round"
      />
      <line
        x1="30"
        y1="66"
        x2="46"
        y2="50"
        stroke="#FFFFFF"
        strokeWidth={12}
        strokeLinecap="round"
      />
      <line
        x1="65.5"
        y1="30.5"
        x2="71.5"
        y2="24.5"
        stroke="#2DD4BF"
        strokeWidth={12}
        strokeLinecap="round"
      />
    </svg>
  )
}

/** 文件清理：文件夹 + × */
export function CleanupIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path d="M3 7.5A2 2 0 0 1 5 5.5h3.4a2 2 0 0 1 1.6.8l1 1.2H19a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
      <path d="M14.2 12.2l4.6 4.6M18.8 12.2l-4.6 4.6" />
    </Glyph>
  )
}

/** 端口释放：插头 + × */
export function PortsIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path d="M8.5 8.5h7v3.5a3.5 3.5 0 0 1-7 0z" />
      <path d="M10.5 4.5v4M13.5 4.5v4" />
      <path d="M12 15.5V20" />
      <path d="M15.6 14.6l4 4M19.6 14.6l-4 4" />
    </Glyph>
  )
}

/** 全局搜索：放大镜 */
export function SearchIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <circle cx="11" cy="11" r="6" />
      <path d="M15.6 15.6L20 20" />
    </Glyph>
  )
}

/** 设置：滑杆 */
export function SettingsIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path d="M4 8h8M16 8h4M4 16h4M12 16h8" />
      <circle cx="14" cy="8" r="2" />
      <circle cx="10" cy="16" r="2" />
    </Glyph>
  )
}

/** 审计日志：时钟 + 回转箭头 */
export function HistoryIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1" />
      <path d="M3.5 5.5V10H8" />
      <path d="M12 8v4.5l3 1.8" />
    </Glyph>
  )
}

/** 系统工具：开口扳手 */
export function SystemToolsIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path d="M20.44 8.2A4 4 0 1 1 15.81 3.56" />
      <path d="M4.5 19.5L13.67 10.33" />
    </Glyph>
  )
}

/** 定时关机：顶部开口的电源圆环 + 竖线 */
export function PowerIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path d="M17.14 5.87A8 8 0 1 1 6.86 5.87" />
      <path d="M12 3v8" />
    </Glyph>
  )
}

/** 展开 / 收起：向下的 V 形箭头 */
export function ChevronDownIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path d="M6 9l6 6 6-6" />
    </Glyph>
  )
}

/** 桌面显示：显示器 + 底座（程序图标缺失时的回退图标） */
export function DesktopIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <rect x="3" y="4" width="18" height="12" rx="2" />
      <path d="M12 16v4" />
      <path d="M8 20h8" />
    </Glyph>
  )
}
