import { useState, type DragEvent } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Section } from '@/components/ui/section'
import { formatBytes, formatCount } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { StagedRow } from './cleanup-model'
import { listItemMotion } from './motion'
import { StatusTag } from './StatusIcon'

export interface StagingPanelProps {
  rows: StagedRow[]
  scanning: boolean
  disabled: boolean
  reducedMotion: boolean
  onDropFiles: (files: FileList | File[]) => void
  onPick: () => void
  onRemove: (path: string) => void
  onClear: () => void
}

function summarize(rows: StagedRow[]): { files: number; bytes: number; missing: number } {
  let files = 0
  let bytes = 0
  let missing = 0
  for (const row of rows) {
    if (!row.root) continue
    if (!row.root.exists) {
      missing += 1
      continue
    }
    files += row.root.fileCount
    bytes += row.root.totalBytes
  }
  return { files, bytes, missing }
}

/** 待处理区：点击或拖放选择路径，去重后列出类型、文件数与总大小。 */
export function StagingPanel({
  rows,
  scanning,
  disabled,
  reducedMotion,
  onDropFiles,
  onPick,
  onRemove,
  onClear,
}: StagingPanelProps) {
  const [dragActive, setDragActive] = useState(false)
  const [hoverActive, setHoverActive] = useState(false)
  const canPick = !disabled && !scanning
  const totals = summarize(rows)

  const onDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    if (!disabled) setDragActive(true)
  }

  const onDragLeave = (event: DragEvent<HTMLDivElement>) => {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return
    setDragActive(false)
  }

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setDragActive(false)
    if (disabled) return
    onDropFiles(event.dataTransfer.files)
  }

  const summaryParts = [
    `${formatCount(rows.length)} 个路径`,
    rows.length > 0 && totals.files > 0 ? `${formatCount(totals.files)} 个文件` : null,
    rows.length > 0 && totals.bytes > 0 ? formatBytes(totals.bytes) : null,
    totals.missing > 0 ? `${formatCount(totals.missing)} 个路径不存在` : null,
  ].filter(Boolean)

  return (
    <Section
      title="待处理路径"
      description="重复路径会自动去重。"
      actions={
        <Button
          variant="ghost"
          size="sm"
          onClick={onClear}
          disabled={disabled || rows.length === 0}
        >
          清空列表
        </Button>
      }
      bodyClassName="flex flex-col gap-3"
    >
      <div
        role="button"
        tabIndex={canPick ? 0 : -1}
        aria-disabled={disabled || undefined}
        aria-label="把文件或文件夹拖到这里，或点击选择文件夹"
        data-testid="cleanup-dropzone"
        data-active={dragActive ? 'true' : 'false'}
        onClick={() => {
          if (canPick) onPick()
        }}
        onKeyDown={(event) => {
          if (!canPick) return
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            onPick()
          }
        }}
        onMouseEnter={() => setHoverActive(true)}
        onMouseLeave={() => setHoverActive(false)}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
        className={cn(
          'flex items-center justify-between gap-3 rounded-md border border-dashed border-border px-4 py-3 transition-colors',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60',
          canPick ? 'cursor-pointer hover:border-accent' : 'cursor-default',
          hoverActive && canPick && 'border-accent bg-accent/5',
          dragActive && 'border-accent bg-accent/10',
          disabled && 'opacity-60',
        )}
      >
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="text-sm text-fg">把文件或文件夹拖到这里，或点击选择</span>
          {dragActive ? null : (
            <span className="text-xs text-fg-muted">点击打开文件夹选择</span>
          )}
        </span>
        {dragActive ? (
          <Badge variant="accent">松开即可添加</Badge>
        ) : (
          <span className="xt-num shrink-0 text-xs text-fg-muted" data-testid="cleanup-staging-summary">
            {rows.length === 0 ? '尚未添加路径' : summaryParts.join(' · ')}
          </span>
        )}
      </div>

      {rows.length > 0 ? (
        <div className="overflow-hidden rounded-md border border-border">
          <div className="hidden items-center gap-3 border-b border-border bg-surface-muted/60 px-3 py-1.5 text-[11px] text-fg-muted sm:flex">
            <span className="w-16 shrink-0">类型</span>
            <span className="min-w-0 flex-1">路径</span>
            <span className="w-24 shrink-0 text-right">文件数</span>
            <span className="w-24 shrink-0 text-right">大小</span>
            <span className="w-14 shrink-0" />
          </div>
          <ul className="xt-scroll flex max-h-72 flex-col divide-y divide-border overflow-auto">
            <AnimatePresence initial={false}>
              {rows.map((row) => (
                <motion.li
                  key={row.path}
                  layout={!reducedMotion}
                  {...listItemMotion(reducedMotion)}
                  className="flex flex-col gap-2 px-3 py-2 sm:flex-row sm:items-center"
                >
                  <div className="flex w-16 shrink-0 items-center">
                    <Badge variant="default">
                      {row.root ? (row.root.type === 'directory' ? '目录' : '文件') : '未扫描'}
                    </Badge>
                  </div>
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="truncate font-mono text-xs text-fg" title={row.path}>
                      {row.path}
                    </span>
                    {row.root && !row.root.exists ? (
                      <span className="truncate text-xs text-danger">
                        {row.root.error ?? '路径不存在'}
                      </span>
                    ) : null}
                    {row.root?.exists && row.root.error ? (
                      <span className="truncate text-xs text-warning">{row.root.error}</span>
                    ) : null}
                    {!row.root && scanning ? (
                      <StatusTag status="scanning" reducedMotion={reducedMotion} />
                    ) : null}
                    {!row.root && !scanning ? (
                      <span className="text-xs text-fg-muted">等待扫描</span>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-3 sm:contents">
                    <span className="xt-num w-24 shrink-0 text-right font-mono text-xs text-fg">
                      {row.root?.exists ? formatCount(row.root.fileCount) : '—'}
                    </span>
                    <span className="xt-num w-24 shrink-0 text-right font-mono text-xs text-fg-muted">
                      {row.root?.exists ? formatBytes(row.root.totalBytes) : '—'}
                    </span>
                    <div className="flex w-14 shrink-0 justify-end">
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`移除 ${row.path}`}
                        onClick={() => onRemove(row.path)}
                        disabled={disabled}
                      >
                        移除
                      </Button>
                    </div>
                  </div>
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        </div>
      ) : null}
    </Section>
  )
}
