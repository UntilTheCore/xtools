/**
 * 优雅关机页面的纯逻辑：平台标签、程序筛选、状态与确认文案。
 * 不依赖 DOM / React，可在 node 环境直接测试。
 */
import type {
  GracefulPlatform,
  GracefulPlatformFilter,
  GracefulProgramItem,
  GracefulState,
} from '@shared/graceful-ipc'

/** 弹窗中展示的平台与顺序 */
export const GRACEFUL_DISPLAY_PLATFORMS: readonly GracefulPlatform[] = ['win32', 'darwin']

export const GRACEFUL_PLATFORM_LABELS: Record<GracefulPlatform, string> = {
  win32: 'Windows',
  darwin: 'macOS',
}

export function platformLabel(platform: GracefulPlatform): string {
  return GRACEFUL_PLATFORM_LABELS[platform]
}

export interface GracefulFilterOption {
  value: GracefulPlatformFilter
  label: string
}

export const GRACEFUL_FILTER_OPTIONS: readonly GracefulFilterOption[] = [
  { value: 'all', label: '全部' },
  { value: 'win32', label: 'Windows' },
  { value: 'darwin', label: 'macOS' },
]

/** 按平台筛选程序：只展示支持所选平台的程序 */
export function filterProgramsByPlatform(
  items: readonly GracefulProgramItem[],
  filter: GracefulPlatformFilter,
): GracefulProgramItem[] {
  if (filter === 'all') return [...items]
  return items.filter((item) => item.platforms.includes(filter))
}

/** 当前设置下实际会在关机时生效的程序 */
export function activeGracefulPrograms(state: GracefulState | null): GracefulProgramItem[] {
  if (!state || !state.enabled) return []
  return state.items.filter((item) => item.supported && item.available && state.programs[item.id])
}

/** 任务面板 / 确认弹窗中的总开关文案 */
export function gracefulEnabledLabel(state: GracefulState | null): string {
  if (!state) return '—'
  return state.enabled ? '开启' : '关闭'
}

/** 确认弹窗中的详细摘要：开启（VMware Workstation：关机前挂起所有正在运行的虚拟机） */
export function summarizeGracefulShutdown(
  state: GracefulState | null,
  currentPlatform: NodeJS.Platform,
): string {
  if (currentPlatform !== 'win32') return '关闭'
  if (!state) return '—'
  if (!state.enabled) return '关闭'
  const active = activeGracefulPrograms(state)
  if (active.length === 0) return '开启（无生效程序）'
  return `开启（${active.map((item) => `${item.name}：${item.description}`).join('；')}）`
}

/** 执行阶段状态文案：正在执行优雅关机：挂起 VMware 虚拟机… */
export function describeExecutingGraceful(state: GracefulState | null): string {
  const active = activeGracefulPrograms(state)
  if (active.length === 0) return '正在执行优雅关机…'
  return `正在执行优雅关机：${active.map((item) => item.actionLabel).join('、')}…`
}
