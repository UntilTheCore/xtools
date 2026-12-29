import { useSyncExternalStore, type ComponentType } from 'react'
import {
  CleanupIcon,
  PortsIcon,
  SettingsIcon,
  SystemToolsIcon,
  type IconProps,
} from '@/components/icons'

export type NavId = 'cleanup' | 'ports' | 'system-tools' | 'settings'

export interface NavItem {
  id: NavId
  label: string
  description: string
  icon: ComponentType<IconProps>
}

export const NAV_ITEMS: NavItem[] = [
  { id: 'cleanup', label: '文件清理', description: '删除构建产物与缓存', icon: CleanupIcon },
  { id: 'ports', label: '端口释放', description: '找出占用端口的进程', icon: PortsIcon },
  { id: 'system-tools', label: '系统工具', description: '定时关机与优雅关机', icon: SystemToolsIcon },
  { id: 'settings', label: '设置', description: '外观与权限', icon: SettingsIcon },
]

export interface NavState {
  active: NavId
}

// ── 极简外部 store：任何组件都可读写，不依赖 React 树 ──────────────
let state: NavState = { active: 'cleanup' }
const listeners = new Set<() => void>()

function setState(next: NavState): void {
  state = next
  for (const listener of listeners) listener()
}

export function getNavState(): NavState {
  return state
}

export function subscribeNav(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useNav(): NavState {
  return useSyncExternalStore(subscribeNav, getNavState)
}

/** 切换当前页面。 */
export function navigate(id: NavId): void {
  setState({ active: id })
}
