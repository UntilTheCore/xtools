import { useEffect, useState } from 'react'
import type { Settings } from '@shared/settings-ipc'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Separator } from '@/components/ui/separator'
import { Switch } from '@/components/ui/switch'
import {
  THRESHOLD_FIELDS,
  validateThreshold,
  type ThresholdField,
  type ThresholdKey,
} from '@/features/settings/settingsLogic'
import { DirFilterPanel } from './DirFilterPanel'

interface ThresholdInputProps {
  field: ThresholdField
  value: number
  onCommit: (value: number) => void
}

/** 阈值输入：即时校验并内联报错，失焦或回车时写回设置。 */
function ThresholdInput({ field, value, onCommit }: ThresholdInputProps) {
  const [draft, setDraft] = useState(String(value))
  const [error, setError] = useState<string | null>(null)
  const inputId = `xtools-threshold-${field.key}`
  const errorId = `${inputId}-error`

  useEffect(() => {
    setDraft(String(value))
    setError(null)
  }, [value])

  const commit = () => {
    const result = validateThreshold(field.key, draft)
    if (!result.ok || result.value === undefined) {
      setError(result.error ?? '请输入正整数')
      return
    }
    setError(null)
    if (result.value !== value) onCommit(result.value)
  }

  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor={inputId} className="text-xs font-medium text-fg">
        {field.label}
      </Label>
      <div className="flex items-center gap-2">
        <Input
          id={inputId}
          value={draft}
          inputMode="numeric"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          onChange={(event) => {
            const next = event.target.value
            setDraft(next)
            const result = validateThreshold(field.key, next)
            setError(result.ok ? null : (result.error ?? '请输入正整数'))
          }}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return
            event.preventDefault()
            commit()
          }}
          className="xt-num font-mono"
        />
        <span className="shrink-0 text-xs text-fg-muted">{field.unit}</span>
      </div>
      {error ? (
        <p id={errorId} className="text-xs text-danger">
          {error}
        </p>
      ) : (
        <p className="text-xs text-fg-muted">{field.description}</p>
      )}
    </div>
  )
}

interface SafetySectionProps {
  settings: Settings
  onUpdate: (patch: Partial<Settings>) => void
  onPermanentChange: (next: boolean) => void
}

/** 删除与安全：永久删除开关 + 异常路径阈值 + 目录过滤。 */
export function SafetySection({ settings, onUpdate, onPermanentChange }: SafetySectionProps) {
  const commitThreshold = (key: ThresholdKey, value: number) => {
    if (key === 'abnormalMaxCount') onUpdate({ abnormalMaxCount: value })
    else if (key === 'abnormalMaxSizeGB') onUpdate({ abnormalMaxSizeGB: value })
    else onUpdate({ abnormalMaxDepth: value })
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <Label htmlFor="xtools-permanent-delete">默认永久删除</Label>
          <p className="text-xs leading-5 text-fg-muted">
            关闭后改为移入回收站，跳过后缀规则不可用。
          </p>
        </div>
        <Switch
          id="xtools-permanent-delete"
          checked={settings.permanentDelete}
          onCheckedChange={onPermanentChange}
        />
      </div>

      <Separator />

      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <h3 className="text-sm font-medium text-fg">异常路径阈值</h3>
          <p className="text-xs leading-5 text-fg-muted">
            启用目录名过滤时，命中数量、目录深度和路径风险会触发异常确认；命中目录内容不会预扫。
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          {THRESHOLD_FIELDS.map((field) => (
            <ThresholdInput
              key={field.key}
              field={field}
              value={settings[field.key]}
              onCommit={(value) => commitThreshold(field.key, value)}
            />
          ))}
        </div>
      </div>

      <Separator />

      <DirFilterPanel settings={settings} onUpdate={onUpdate} />
    </div>
  )
}
