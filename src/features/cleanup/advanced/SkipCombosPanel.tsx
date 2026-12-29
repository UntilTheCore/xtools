import { useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import type { SkipCombo } from '@shared/settings-ipc'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useListItemMotion } from '@/features/settings/motionTokens'
import {
  formatExts,
  removeCombo,
  renameCombo,
  updateComboExts,
  type ComboResult,
} from '@/features/settings/settingsLogic'

type EditTarget = 'name' | 'exts'

interface ComboRowProps {
  combo: SkipCombo
  onRename: (raw: string) => string | null
  onUpdateExts: (raw: string) => string | null
  onRemove: () => void
}

/** 单条常用跳过组合：行内重命名、编辑后缀与删除。 */
function ComboRow({ combo, onRename, onUpdateExts, onRemove }: ComboRowProps) {
  const [editing, setEditing] = useState<EditTarget | null>(null)
  const [draft, setDraft] = useState('')
  const [error, setError] = useState<string | null>(null)

  const startEdit = (target: EditTarget) => {
    setEditing(target)
    setDraft(target === 'name' ? combo.name : formatExts(combo.exts))
    setError(null)
  }

  const cancel = () => {
    setEditing(null)
    setError(null)
  }

  const save = () => {
    if (editing === null) return
    const message = editing === 'name' ? onRename(draft) : onUpdateExts(draft)
    if (message) {
      setError(message)
      return
    }
    cancel()
  }

  if (editing !== null) {
    return (
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-2">
          <Input
            value={draft}
            autoFocus
            aria-label={editing === 'name' ? '组合名称' : '后缀列表'}
            placeholder={editing === 'name' ? '组合名称' : '后缀，逗号或空格分隔'}
            onChange={(event) => {
              setDraft(event.target.value)
              if (error) setError(null)
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                save()
              } else if (event.key === 'Escape') {
                event.preventDefault()
                cancel()
              }
            }}
            className={editing === 'exts' ? 'font-mono' : undefined}
          />
          <Button type="button" size="sm" onClick={save}>
            保存
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={cancel}>
            取消
          </Button>
        </div>
        {error ? <p className="text-xs text-danger">{error}</p> : null}
      </div>
    )
  }

  const extsText = formatExts(combo.exts)

  return (
    <div className="flex items-center gap-3">
      <span className="w-32 shrink-0 truncate text-sm text-fg" title={combo.name}>
        {combo.name}
      </span>
      <span
        className="min-w-0 flex-1 truncate font-mono text-xs text-fg-muted"
        title={extsText || undefined}
      >
        {extsText || '—'}
      </span>
      <Button type="button" variant="ghost" size="sm" onClick={() => startEdit('name')}>
        重命名
      </Button>
      <Button type="button" variant="ghost" size="sm" onClick={() => startEdit('exts')}>
        编辑后缀
      </Button>
      <Button type="button" variant="ghost" size="sm" onClick={onRemove}>
        删除
      </Button>
    </div>
  )
}

interface SkipCombosPanelProps {
  combos: readonly SkipCombo[]
  onChange: (combos: SkipCombo[]) => void
}

/** 常用跳过组合列表：组合由文件清理页保存，这里负责重命名、编辑后缀与删除。 */
export function SkipCombosPanel({ combos, onChange }: SkipCombosPanelProps) {
  const itemMotion = useListItemMotion()

  const apply = (result: ComboResult): string | null => {
    if (!result.ok) return result.error ?? '操作失败'
    onChange(result.combos)
    return null
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h3 className="text-sm font-medium text-fg">常用跳过组合</h3>
        <p className="text-xs text-fg-muted">
          在文件清理页保存的后缀组合会出现在这里，可重命名、编辑后缀或删除。
        </p>
      </div>

      <ul className="divide-y divide-border rounded-md border border-border">
        <AnimatePresence initial={false}>
          {combos.map((combo, index) => (
            <motion.li key={combo.name} {...itemMotion} className="px-3 py-2">
              <ComboRow
                combo={combo}
                onRename={(raw) => apply(renameCombo(combos, index, raw))}
                onUpdateExts={(raw) => apply(updateComboExts(combos, index, raw))}
                onRemove={() => onChange(removeCombo(combos, index))}
              />
            </motion.li>
          ))}
        </AnimatePresence>
        {combos.length === 0 ? (
          <li className="px-3 py-2 text-xs text-fg-muted">
            暂无常用跳过组合，可在文件清理页保存当前勾选的后缀。
          </li>
        ) : null}
      </ul>
    </div>
  )
}
