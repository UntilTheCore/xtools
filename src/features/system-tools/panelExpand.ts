import type { SystemToolsExpandMode } from '@shared/settings-ipc'

/** 系统工具页的功能面板 id（按页面从上到下排列，用于"展开首个"） */
export const TOOL_PANEL_IDS = ['shutdown'] as const
export type ToolPanelId = (typeof TOOL_PANEL_IDS)[number]
export type ToolPanelExpandState = Record<ToolPanelId, boolean>

/** 规整持久化值；非法值回退为"全部关闭" */
export function normalizeExpandMode(value: unknown): SystemToolsExpandMode {
  return value === 'expanded' || value === 'first' || value === 'collapsed' ? value : 'collapsed'
}

/** 按默认展开行为计算各面板的初始展开状态 */
export function defaultPanelState(mode: unknown): ToolPanelExpandState {
  const normalized = normalizeExpandMode(mode)
  return Object.fromEntries(
    TOOL_PANEL_IDS.map((id, index) => [
      id,
      normalized === 'expanded' || (normalized === 'first' && index === 0),
    ]),
  ) as ToolPanelExpandState
}
