import type { Settings } from '@shared/settings-ipc'
import { Separator } from '@/components/ui/separator'
import { CommonDirNamesPanel } from './CommonDirNamesPanel'
import { SkipCombosPanel } from './SkipCombosPanel'

interface ListsSectionProps {
  settings: Settings
  onUpdate: (patch: Partial<Settings>) => void
}

/** 常用列表：常用移除目录名 + 常用跳过组合，每次改动立即持久化。 */
export function ListsSection({ settings, onUpdate }: ListsSectionProps) {
  return (
    <div className="flex flex-col gap-4">
      <p className="text-xs text-fg-muted">改动立即保存，全局搜索会在聚焦时重新读取。</p>
      <CommonDirNamesPanel
        names={settings.commonDirNames}
        onChange={(names) => onUpdate({ commonDirNames: names })}
      />
      <Separator />
      <SkipCombosPanel
        combos={settings.skipCombos}
        onChange={(combos) => onUpdate({ skipCombos: combos })}
      />
    </div>
  )
}
