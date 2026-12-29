import type { ThemeMode } from '@shared/settings-ipc'
import { useTheme } from '@/app/theme'
import { cn } from '@/lib/utils'
import { SettingsSection } from './SettingsSection'

const THEME_OPTIONS: readonly { mode: ThemeMode; label: string }[] = [
  { mode: 'system', label: '跟随系统' },
  { mode: 'light', label: '浅色' },
  { mode: 'dark', label: '深色' },
]

/** 外观：主题模式。切换统一走 useTheme().setMode，保证外壳同步重渲染。 */
export function AppearanceSection() {
  const { mode, setMode } = useTheme()

  return (
    <SettingsSection title="外观" description="主题默认跟随系统，可固定为浅色或深色；应用图标与托盘图标不随主题变化。">
      <div className="flex items-center justify-between gap-4">
        <span className="text-sm font-medium text-fg">主题</span>
        <div
          role="radiogroup"
          aria-label="主题"
          className="inline-flex shrink-0 items-center gap-1 rounded-md border border-border p-1"
        >
          {THEME_OPTIONS.map((option) => {
            const selected = option.mode === mode
            return (
              <button
                key={option.mode}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => setMode(option.mode)}
                className={cn(
                  'h-7 rounded px-3 text-xs transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  selected ? 'bg-accent/10 text-accent-text' : 'text-fg-muted hover:text-fg',
                )}
              >
                {option.label}
              </button>
            )
          })}
        </div>
      </div>
    </SettingsSection>
  )
}
