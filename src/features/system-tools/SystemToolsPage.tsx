import { useCallback, useEffect, useState } from 'react'
import {
  SETTINGS_CHANNELS,
  type Settings,
  type SystemToolsExpandMode,
} from '@shared/settings-ipc'
import { SettingsIcon } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { invoke } from '@/lib/ipc'
import {
  defaultPanelState,
  normalizeExpandMode,
  type ToolPanelExpandState,
  type ToolPanelId,
} from './panelExpand'
import { ShutdownCard } from './ShutdownCard'
import { SystemToolsSettingsDialog } from './SystemToolsSettingsDialog'

const EXPAND_MODE_LABELS: Record<SystemToolsExpandMode, string> = {
  collapsed: '全部收起',
  expanded: '全部展开',
  first: '仅展开首个',
}

/** 系统工具页：系统级定时任务入口，功能面板可折叠。 */
export function SystemToolsPage() {
  const [mode, setMode] = useState<SystemToolsExpandMode>('collapsed')
  const [expanded, setExpanded] = useState<ToolPanelExpandState>(() =>
    defaultPanelState('collapsed'),
  )
  const [settingsOpen, setSettingsOpen] = useState(false)

  useEffect(() => {
    let active = true
    invoke<Settings>(SETTINGS_CHANNELS.get)
      .then((settings) => {
        if (!active) return
        const nextMode = normalizeExpandMode(settings.systemToolsExpandMode)
        setMode(nextMode)
        setExpanded(defaultPanelState(nextMode))
      })
      .catch(() => {
        // 读取设置失败时保持默认：全部关闭
      })
    return () => {
      active = false
    }
  }, [])

  const changeMode = useCallback((next: SystemToolsExpandMode) => {
    setMode(next)
    setExpanded(defaultPanelState(next))
    void invoke(SETTINGS_CHANNELS.update, { systemToolsExpandMode: next }).catch(() => {
      // 写入失败仅影响持久化
    })
  }, [])

  const togglePanel = useCallback((id: ToolPanelId) => {
    setExpanded((previous) => ({ ...previous, [id]: !previous[id] }))
  }, [])

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-fg-muted">
          功能面板默认：<span className="text-fg">{EXPAND_MODE_LABELS[mode]}</span>
        </span>
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label="面板默认展开设置"
                onClick={() => setSettingsOpen(true)}
              >
                <SettingsIcon size={16} />
                展开设置
              </Button>
            </TooltipTrigger>
            <TooltipContent>面板默认展开设置</TooltipContent>
          </Tooltip>
        </TooltipProvider>
      </header>

      <ShutdownCard
        expanded={expanded.shutdown}
        onToggle={() => togglePanel('shutdown')}
      />

      <SystemToolsSettingsDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        mode={mode}
        onModeChange={changeMode}
      />
    </div>
  )
}
