import { useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useListItemMotion } from '@/features/settings/motionTokens'
import { addDirName, removeDirName } from '@/features/settings/settingsLogic'

interface CommonDirNamesPanelProps {
  names: readonly string[]
  onChange: (names: string[]) => void
}

/** 常用移除目录名：新增（去空白、拒绝空值与重复）与移除，改动立即写回设置。 */
export function CommonDirNamesPanel({ names, onChange }: CommonDirNamesPanelProps) {
  const [draft, setDraft] = useState('')
  const [error, setError] = useState<string | null>(null)
  const itemMotion = useListItemMotion()

  const submit = () => {
    const result = addDirName(names, draft)
    if (!result.ok) {
      setError(result.error ?? '添加失败')
      return
    }
    setError(null)
    setDraft('')
    onChange(result.names)
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h3 className="text-sm font-medium text-fg">常用移除目录名</h3>
        <p className="text-xs text-fg-muted">
          文件清理页的目录名快捷芯片与全局搜索都读取该列表。
        </p>
      </div>

      <div className="flex items-start gap-2">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <Input
            value={draft}
            aria-label="新增常用目录名"
            placeholder="输入目录名，例如 coverage"
            onChange={(event) => {
              setDraft(event.target.value)
              if (error) setError(null)
            }}
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return
              event.preventDefault()
              submit()
            }}
            className="font-mono"
          />
          {error ? <p className="text-xs text-danger">{error}</p> : null}
        </div>
        <Button type="button" variant="outline" onClick={submit}>
          添加
        </Button>
      </div>

      <ul className="divide-y divide-border rounded-md border border-border">
        <AnimatePresence initial={false}>
          {names.map((name) => (
            <motion.li
              key={name}
              {...itemMotion}
              className="flex items-center justify-between gap-2 px-3 py-2"
            >
              <span className="truncate font-mono text-sm text-fg" title={name}>
                {name}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => onChange(removeDirName(names, name))}
              >
                移除
              </Button>
            </motion.li>
          ))}
        </AnimatePresence>
        {names.length === 0 ? (
          <li className="px-3 py-2 text-xs text-fg-muted">暂无常用目录名。</li>
        ) : null}
      </ul>
    </div>
  )
}
