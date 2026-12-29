import { useState, type KeyboardEvent } from 'react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Section } from '@/components/ui/section'
import { Switch } from '@/components/ui/switch'
import { formatCount } from '@/lib/format'
import { formatDirNames, parseDirNames } from './cleanup-model'
import { StatusTag } from './StatusIcon'

export interface DirNamePanelProps {
  /** 当前已选的目录名集合（按并集匹配，空集合表示不过滤） */
  dirNames: string[]
  /** 已生效（防抖后）的目录名集合 */
  activeDirNames: string[]
  onAddDirNames: (raw: string) => void
  onRemoveDirName: (name: string) => void
  onToggleDirName: (name: string) => void
  onClearDirNames: () => void
  /** 深度扫描：关闭后只匹配路径第一层的目录；不持久化 */
  deepScan: boolean
  onDeepScanChange: (next: boolean) => void
  commonDirNames: string[]
  onAddCommon: (raw: string) => void
  scanning: boolean
  scanProgress: { scannedDirs: number; matched: number } | null
  scanError: string | null
  scanCanceled: boolean
  matchCount: number
  onCancelScan: () => void
  onRescan: () => void
  disabled: boolean
  reducedMotion: boolean
}

/** 目录名过滤：可选，只处理该路径树下名称匹配的目录（多个名称按并集匹配）；执行完成后保留输入。 */
export function DirNamePanel({
  dirNames,
  activeDirNames,
  onAddDirNames,
  onRemoveDirName,
  onToggleDirName,
  onClearDirNames,
  deepScan,
  onDeepScanChange,
  commonDirNames,
  onAddCommon,
  scanning,
  scanProgress,
  scanError,
  scanCanceled,
  matchCount,
  onCancelScan,
  onRescan,
  disabled,
  reducedMotion,
}: DirNamePanelProps) {
  const [draft, setDraft] = useState('')
  const [commonDraft, setCommonDraft] = useState('')
  const filterEnabled = activeDirNames.length > 0
  const noMatch =
    filterEnabled && !scanning && !scanError && !scanCanceled && matchCount === 0
  const selectedKeys = new Set(dirNames.map((name) => name.toLowerCase()))

  const submitDraft = () => {
    if (parseDirNames(draft).length === 0) return
    onAddDirNames(draft)
    setDraft('')
  }

  const onDraftKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter') return
    event.preventDefault()
    submitDraft()
  }

  const submitCommon = () => {
    if (commonDraft.trim().length === 0) return
    onAddCommon(commonDraft)
    setCommonDraft('')
  }

  return (
    <Section
      title="目录名过滤"
      description="可选。只处理该路径树下名称匹配的目录（不区分大小写，多个名称按并集匹配）；未填写时删除路径本身及其全部内容。"
      actions={
        <div
          className="flex shrink-0 items-center gap-2"
          title={filterEnabled ? undefined : '填写目录名后生效'}
        >
          <Label htmlFor="cleanup-deep-scan" className="font-normal">
            深度扫描
          </Label>
          <Switch
            id="cleanup-deep-scan"
            checked={deepScan}
            disabled={disabled || !filterEnabled}
            onCheckedChange={onDeepScanChange}
          />
        </div>
      }
      bodyClassName="flex flex-col gap-3"
    >
      <div className="flex flex-col gap-2">
        {dirNames.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5" data-testid="cleanup-dir-tokens">
            {dirNames.map((name) => (
              <span
                key={name}
                className="inline-flex items-center rounded border border-border bg-surface-muted"
              >
                <span className="px-2 py-1 font-mono text-xs text-fg">{name}</span>
                <button
                  type="button"
                  aria-label={`删除目录名 ${name}`}
                  onClick={() => onRemoveDirName(name)}
                  disabled={disabled}
                  className="rounded-r px-2 py-2 text-xs text-fg-muted outline-none transition-colors hover:text-danger focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                >
                  ×
                </button>
              </span>
            ))}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onClearDirNames}
              disabled={disabled}
            >
              清空目录名
            </Button>
          </div>
        ) : null}
        <div className="flex items-center gap-2">
          <Label htmlFor="cleanup-dir-name" className="sr-only">
            目录名
          </Label>
          <Input
            id="cleanup-dir-name"
            value={draft}
            placeholder="输入目录名后按回车，例如 node_modules、dist"
            className="font-mono"
            disabled={disabled}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={onDraftKeyDown}
          />
          <Button
            type="button"
            variant="outline"
            onClick={submitDraft}
            disabled={disabled || parseDirNames(draft).length === 0}
            className="shrink-0 whitespace-nowrap"
          >
            添加目录名
          </Button>
        </div>
        <p className="text-xs text-fg-muted">
          按回车或点击“添加目录名”确认；可用逗号或空格一次输入多个名称。
        </p>
      </div>

      <div className="flex flex-col gap-2 rounded-md border border-border bg-surface-muted/40 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-fg-muted">常用移除目录</span>
          {commonDirNames.length === 0 ? (
            <span className="text-xs text-fg-muted">暂无，可在下方输入后点击“加入常用”</span>
          ) : (
            commonDirNames.map((name) => {
              const active = selectedKeys.has(name.toLowerCase())
              return (
                <button
                  key={name}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onToggleDirName(name)}
                  disabled={disabled}
                  className={
                    active
                      ? 'inline-flex items-center gap-1 rounded border border-accent bg-accent/15 px-2 py-1 font-mono text-xs text-fg outline-none transition-colors hover:bg-accent/25 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50'
                      : 'inline-flex items-center gap-1 rounded border border-border bg-surface px-2 py-1 font-mono text-xs text-fg outline-none transition-colors hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50'
                  }
                >
                  {active ? <span aria-hidden="true">✓</span> : null}
                  {name}
                </button>
              )
            })
          )}
        </div>
        <div className="flex items-center gap-2">
          <Input
            value={commonDraft}
            aria-label="新增常用目录名"
            placeholder="输入目录名后加入常用，例如 coverage"
            className="h-8 font-mono text-xs"
            disabled={disabled}
            onChange={(event) => setCommonDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return
              event.preventDefault()
              submitCommon()
            }}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={submitCommon}
            disabled={disabled || commonDraft.trim().length === 0}
            className="shrink-0 whitespace-nowrap"
          >
            加入常用
          </Button>
        </div>
      </div>

      {scanning ? (
        <div className="flex items-center gap-3">
          <StatusTag status="scanning" reducedMotion={reducedMotion} />
          <span className="xt-num font-mono text-xs text-fg-muted">
            已搜索 {formatCount(scanProgress?.scannedDirs ?? 0)} 个目录 · 已命中{' '}
            {formatCount(scanProgress?.matched ?? 0)} 个
          </span>
          <Button variant="ghost" size="sm" onClick={onCancelScan}>
            取消扫描
          </Button>
        </div>
      ) : null}

      {scanError ? (
        <Alert variant="danger">
          <AlertTitle>扫描失败</AlertTitle>
          <AlertDescription className="flex items-center justify-between gap-2">
            <span className="min-w-0 font-mono text-xs break-all">{scanError}</span>
            <Button variant="outline" size="sm" onClick={onRescan}>
              重新扫描
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}

      {scanCanceled && !scanning ? (
        <Alert variant="warning">
          <AlertTitle>扫描已取消</AlertTitle>
          <AlertDescription className="flex items-center justify-between gap-2">
            <span>结果不完整，重新扫描后才能开始执行。</span>
            <Button variant="outline" size="sm" onClick={onRescan}>
              重新扫描
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}

      {noMatch ? (
        <Alert variant="warning">
          <AlertDescription>
            未找到名为 {formatDirNames(activeDirNames)} 的目录
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
        <span className="flex flex-wrap items-center gap-2 text-xs text-fg-muted">
          <Badge variant={filterEnabled ? 'accent' : 'default'}>当前删除范围</Badge>
          {filterEnabled
            ? `仅删除名称为 ${formatDirNames(activeDirNames)} 的目录（共 ${formatCount(matchCount)} 个），其余内容不受影响。`
            : '待处理路径本身及其全部内容。'}
        </span>
        {filterEnabled ? (
          <span className="text-xs text-fg-muted">
            深度扫描：{deepScan ? '进入未命中的子目录继续查找' : '只匹配路径第一层'}
          </span>
        ) : null}
      </div>
    </Section>
  )
}
