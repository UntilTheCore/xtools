import { useState } from 'react'
import { useEffect } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import type { SkipCombo } from '@shared/settings-ipc'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Section } from '@/components/ui/section'
import { Switch } from '@/components/ui/switch'
import { formatCount } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { ExtensionRow } from './cleanup-model'
import { listItemMotion } from './motion'

export interface SkipExtPanelProps {
  rows: ExtensionRow[]
  selected: ReadonlySet<string>
  onToggle: (ext: string, checked: boolean) => void
  onAddCustom: (raw: string) => boolean
  onRemoveCustom: (ext: string) => void
  combos: SkipCombo[]
  onSaveCombo: (name: string) => boolean
  onApplyCombo: (combo: SkipCombo) => void
  onDeleteCombo: (name: string) => void
  /** 是否启用跳过后缀（仅本页会话） */
  enabled: boolean
  onEnabledChange: (next: boolean) => void
  /** 打开开关需要补一次后缀统计扫描时，先让用户确认 */
  restartAskOpen: boolean
  onRestartConfirm: (silence: boolean) => void
  onRestartCancel: () => void
  /** 回收站模式整项移入回收站，不应用跳过规则 */
  permanent: boolean
  /** 目录名过滤模式不会进入待删目录，因此无法预统计后缀 */
  contentSkipped: boolean
  disabled: boolean
  reducedMotion: boolean
}

interface SkipExtRestartDialogProps {
  open: boolean
  onCancel: () => void
  onConfirm: (silence: boolean) => void
}

/** 打开开关将重新扫描：确认后开始，可勾选本次应用运行内不再提醒。 */
function SkipExtRestartDialog({ open, onCancel, onConfirm }: SkipExtRestartDialogProps) {
  const [silence, setSilence] = useState(false)

  useEffect(() => {
    if (open) setSilence(false)
  }, [open])

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onCancel()
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>打开跳过后缀需要重新扫描</DialogTitle>
          <DialogDescription>
            当前扫描结果没有后缀统计。继续将重新扫描已添加的路径，扫描进度会重新开始；已处理的异常路径状态会保留。
          </DialogDescription>
        </DialogHeader>

        <div className="mt-4 flex items-center gap-2">
          <Checkbox
            id="cleanup-skip-ext-silence"
            checked={silence}
            onCheckedChange={(value) => setSilence(value === true)}
          />
          <Label htmlFor="cleanup-skip-ext-silence" className="font-normal">
            不再提醒（本次应用运行内）
          </Label>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onCancel}>
            取消
          </Button>
          <Button onClick={() => onConfirm(silence)}>继续并重新扫描</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** 跳过后缀面板：右上角开关控制是否启用，展开后可加自定义后缀与常用跳过组合。 */
export function SkipExtPanel({
  rows,
  selected,
  onToggle,
  onAddCustom,
  onRemoveCustom,
  combos,
  onSaveCombo,
  onApplyCombo,
  onDeleteCombo,
  enabled,
  onEnabledChange,
  restartAskOpen,
  onRestartConfirm,
  onRestartCancel,
  permanent,
  contentSkipped,
  disabled,
  reducedMotion,
}: SkipExtPanelProps) {
  const [customInput, setCustomInput] = useState('')
  const [comboName, setComboName] = useState('')
  const locked = disabled || !permanent

  const description = !permanent
    ? '回收站模式下整项移入回收站，不应用跳过后缀规则；开启“永久删除”后可使用。'
    : enabled
      ? '勾选的后缀会被保留，其余文件删除；每次执行后重置勾选。'
      : '开启后可指定要保留的后缀，其余文件删除。'

  const submitCustom = () => {
    if (onAddCustom(customInput)) setCustomInput('')
  }

  const submitCombo = () => {
    if (onSaveCombo(comboName)) setComboName('')
  }

  return (
    <>
      <Section
        title="跳过后缀"
        description={description}
        actions={
          <Switch
            id="cleanup-skip-ext-enabled"
            aria-label="启用跳过后缀"
            checked={enabled}
            disabled={disabled || !permanent}
            onCheckedChange={onEnabledChange}
          />
        }
        collapsed={!enabled}
      >
        <div className="flex flex-col gap-3">
          {!permanent ? (
                  <Alert variant="default">
                    <AlertDescription>
                      当前为回收站模式：整项移入回收站，不应用跳过后缀规则。
                    </AlertDescription>
                  </Alert>
                ) : null}

                <div className={cn('flex flex-col gap-3', locked && 'pointer-events-none opacity-50')}>
                  {rows.length === 0 ? (
                    <p className="text-xs text-fg-muted">
                      {contentSkipped
                        ? '当前模式不预扫待删目录内容；可添加自定义后缀，执行时仍会应用跳过规则'
                        : '扫描完成后在这里列出可跳过的后缀'}
                    </p>
                  ) : (
                    <div className="overflow-hidden rounded-md border border-border">
                      <div className="hidden items-center gap-3 border-b border-border bg-surface-muted/60 px-3 py-1.5 text-[11px] text-fg-muted sm:flex">
                        <span className="w-4 shrink-0" aria-hidden="true" />
                        <span className="min-w-0 flex-1">后缀</span>
                        <span className="w-24 shrink-0 text-right">文件数</span>
                        <span className="w-14 shrink-0" />
                      </div>
                      <ul className="xt-scroll flex max-h-64 flex-col divide-y divide-border overflow-auto">
                        <AnimatePresence initial={false}>
                          {rows.map((row) => (
                            <motion.li
                              key={row.ext}
                              layout={!reducedMotion}
                              {...listItemMotion(reducedMotion)}
                              className="flex items-center gap-3 px-3 py-1.5"
                            >
                              <Checkbox
                                id={`cleanup-ext-${row.ext}`}
                                checked={selected.has(row.ext)}
                                disabled={locked}
                                onCheckedChange={(value) => onToggle(row.ext, value === true)}
                              />
                              <Label
                                htmlFor={`cleanup-ext-${row.ext}`}
                                className="flex min-w-0 flex-1 items-center gap-2 font-mono text-xs font-normal"
                              >
                                <span className="truncate">.{row.ext}</span>
                                {row.custom ? <span className="text-fg-muted">自定义</span> : null}
                              </Label>
                              <span className="xt-num w-24 shrink-0 text-right font-mono text-xs text-fg-muted">
                                {row.count === null ? '—' : `${formatCount(row.count)} 个`}
                              </span>
                              <div className="flex w-14 shrink-0 justify-end">
                                {row.custom ? (
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    aria-label={`移除后缀 ${row.ext}`}
                                    onClick={() => onRemoveCustom(row.ext)}
                                    disabled={locked}
                                  >
                                    移除
                                  </Button>
                                ) : null}
                              </div>
                            </motion.li>
                          ))}
                        </AnimatePresence>
                      </ul>
                    </div>
                  )}

                  <div className="flex items-end gap-2">
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <Label htmlFor="cleanup-custom-ext">自定义后缀</Label>
                      <Input
                        id="cleanup-custom-ext"
                        value={customInput}
                        placeholder="例如 log"
                        className="font-mono"
                        disabled={locked}
                        onChange={(event) => setCustomInput(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') {
                            event.preventDefault()
                            submitCustom()
                          }
                        }}
                      />
                    </div>
                    <Button variant="outline" onClick={submitCustom} disabled={locked}>
                      添加后缀
                    </Button>
                  </div>

                  <div className="flex items-end gap-2">
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <Label htmlFor="cleanup-combo-name">保存为常用组合</Label>
                      <Input
                        id="cleanup-combo-name"
                        value={comboName}
                        placeholder="组合名称，例如 日志与缓存"
                        disabled={locked}
                        onChange={(event) => setComboName(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') {
                            event.preventDefault()
                            submitCombo()
                          }
                        }}
                      />
                    </div>
                    <Button
                      variant="outline"
                      onClick={submitCombo}
                      disabled={locked || selected.size === 0}
                    >
                      保存组合
                    </Button>
                  </div>

                  {combos.length > 0 ? (
                    <ul className="flex flex-col divide-y divide-border rounded-md border border-border">
                      {combos.map((combo) => (
                        <li key={combo.name} className="flex items-center gap-2 px-3 py-1.5">
                          <span className="truncate text-xs text-fg">{combo.name}</span>
                          <span className="min-w-0 flex-1 truncate font-mono text-xs text-fg-muted">
                            {combo.exts.map((ext) => `.${ext}`).join(' ')}
                          </span>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => onApplyCombo(combo)}
                            disabled={locked}
                          >
                            应用
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={`删除组合 ${combo.name}`}
                            onClick={() => onDeleteCombo(combo.name)}
                          >
                            删除
                          </Button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-xs text-fg-muted">暂无常用跳过组合</p>
                  )}
                </div>
        </div>
      </Section>

      <SkipExtRestartDialog
        open={restartAskOpen}
        onCancel={onRestartCancel}
        onConfirm={onRestartConfirm}
      />
    </>
  )
}
