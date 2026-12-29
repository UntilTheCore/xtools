import type { SystemToolsExpandMode } from '@shared/settings-ipc'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { cn } from '@/lib/utils'

const EXPAND_OPTIONS: readonly {
  mode: SystemToolsExpandMode
  label: string
  description: string
}[] = [
  { mode: 'collapsed', label: '全部关闭', description: '进入页面时所有功能面板保持收起' },
  { mode: 'expanded', label: '全部展开', description: '进入页面时展开所有功能面板' },
  { mode: 'first', label: '展开首个', description: '进入页面时只展开第一个功能面板' },
]

export interface SystemToolsSettingsDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  mode: SystemToolsExpandMode
  onModeChange: (mode: SystemToolsExpandMode) => void
}

/** 系统工具设置：功能面板的默认展开行为，改动立即保存。 */
export function SystemToolsSettingsDialog({
  open,
  onOpenChange,
  mode,
  onModeChange,
}: SystemToolsSettingsDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <div className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>系统工具设置</DialogTitle>
            <DialogDescription>选择进入系统工具页时功能面板的默认展开方式，改动立即生效。</DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium text-fg">默认展开行为</span>
            <div role="radiogroup" aria-label="默认展开行为" className="flex flex-col gap-2">
              {EXPAND_OPTIONS.map((option) => {
                const selected = option.mode === mode
                return (
                  <button
                    key={option.mode}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => onModeChange(option.mode)}
                    className={cn(
                      'flex flex-col gap-1 rounded-md border px-3 py-2 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      selected
                        ? 'border-accent/40 bg-accent/10'
                        : 'border-border hover:bg-surface-muted',
                    )}
                  >
                    <span
                      className={cn(
                        'text-sm font-medium',
                        selected ? 'text-accent-text' : 'text-fg',
                      )}
                    >
                      {option.label}
                    </span>
                    <span className="text-xs text-fg-muted">{option.description}</span>
                  </button>
                )
              })}
            </div>
          </div>

          <DialogFooter className="mt-0">
            <DialogClose asChild>
              <Button type="button" variant="outline">
                关闭
              </Button>
            </DialogClose>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  )
}
