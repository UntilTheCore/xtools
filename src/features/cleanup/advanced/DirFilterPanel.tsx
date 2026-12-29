import { useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import type { Settings } from '@shared/settings-ipc'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { formatCount } from '@/lib/format'
import { appendCommonDirName, removeCommonDirName } from '../cleanup-model'

interface DirFilterPanelProps {
  settings: Settings
  onUpdate: (patch: Partial<Settings>) => void
}

/** 目录过滤：扫描目录名时跳过列表中的目录（命中优先），默认启用；改动立即保存。 */
export function DirFilterPanel({ settings, onUpdate }: DirFilterPanelProps) {
  const [draft, setDraft] = useState('')
  const [error, setError] = useState<string | null>(null)
  const names = settings.excludeDirNames

  const submit = () => {
    const next = appendCommonDirName(names, draft)
    if (!next) {
      setError('目录名无效或已存在')
      return
    }
    setError(null)
    setDraft('')
    onUpdate({ excludeDirNames: next })
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <Label htmlFor="xtools-exclude-dirs" className="text-sm">
            目录过滤
          </Label>
          <p className="text-xs leading-5 text-fg-muted">
            扫描时跳过以下目录，不再进入其中查找；目录本身命中目录名时仍按匹配处理。仅填写目录名时生效。
          </p>
        </div>
        <Switch
          id="xtools-exclude-dirs"
          checked={settings.excludeDirsEnabled}
          onCheckedChange={(next) => onUpdate({ excludeDirsEnabled: next })}
        />
      </div>

      <div className="flex items-start gap-2">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <Input
            value={draft}
            aria-label="新增过滤目录名"
            placeholder="输入目录名，例如 .cache"
            className="font-mono"
            onChange={(event) => {
              setDraft(event.target.value)
              if (error) setError(null)
            }}
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return
              event.preventDefault()
              submit()
            }}
          />
          {error ? <p className="text-xs text-danger">{error}</p> : null}
        </div>
        <Button type="button" variant="outline" onClick={submit}>
          添加过滤目录
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <span className="xt-num text-xs text-fg-muted">共 {formatCount(names.length)} 个</span>
        {names.length === 0 ? (
          <span className="text-xs text-fg-muted">暂无过滤目录，所有目录都会被扫描。</span>
        ) : (
          <AnimatePresence initial={false}>
            {names.map((name) => (
              <motion.span
                key={name}
                layout="position"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.12, ease: 'easeOut' }}
                className="inline-flex items-center rounded border border-border bg-surface-muted"
              >
                <span className="px-2 py-1 font-mono text-xs text-fg">{name}</span>
                <button
                  type="button"
                  aria-label={`移除过滤目录 ${name}`}
                  onClick={() => onUpdate({ excludeDirNames: removeCommonDirName(names, name) })}
                  className="rounded-r px-1.5 py-1 text-xs text-fg-muted outline-none transition-colors hover:text-danger focus-visible:ring-2 focus-visible:ring-ring"
                >
                  ×
                </button>
              </motion.span>
            ))}
          </AnimatePresence>
        )}
      </div>
    </div>
  )
}
