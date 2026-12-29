import { useEffect, useState } from 'react'
import { FaApple, FaWindows } from 'react-icons/fa6'
import type {
  GracefulPlatform,
  GracefulPlatformFilter,
  GracefulProgramItem,
  GracefulState,
  GracefulUpdateRequest,
} from '@shared/graceful-ipc'
import { DesktopIcon } from '@/components/icons'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  GRACEFUL_DISPLAY_PLATFORMS,
  GRACEFUL_FILTER_OPTIONS,
  filterProgramsByPlatform,
  platformLabel,
} from './gracefulLogic'

function PlatformIcon({ platform }: { platform: GracefulPlatform }) {
  return platform === 'win32' ? (
    <FaWindows size={16} className="shrink-0" aria-hidden="true" />
  ) : (
    <FaApple size={16} className="shrink-0" aria-hidden="true" />
  )
}

function PlatformBadges({ item }: { item: GracefulProgramItem }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {GRACEFUL_DISPLAY_PLATFORMS.map((platform) => {
        const supported = item.platforms.includes(platform)
        const label = platformLabel(platform)
        return (
          <Badge
            key={platform}
            variant={supported ? 'accent' : 'default'}
            className={supported ? 'gap-1' : 'gap-1 text-fg-muted'}
            title={supported ? `${item.name} 支持 ${label}` : `${item.name} 不支持 ${label}`}
          >
            <PlatformIcon platform={platform} />
            {supported ? label : `${label}（不支持）`}
          </Badge>
        )
      })}
    </div>
  )
}

interface ProgramRowProps {
  item: GracefulProgramItem
  checked: boolean
  disabled: boolean
  onCheckedChange: (checked: boolean) => void
}

function ProgramRow({ item, checked, disabled, onCheckedChange }: ProgramRowProps) {
  return (
    <div className="flex items-start justify-between gap-4 px-4 py-3">
      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex items-center gap-2">
          {item.iconDataUrl ? (
            <img
              src={item.iconDataUrl}
              alt=""
              width={16}
              height={16}
              className="shrink-0"
              aria-hidden="true"
            />
          ) : (
            <DesktopIcon size={16} className="shrink-0 text-fg-muted" />
          )}
          <span className="text-sm font-medium text-fg">{item.name}</span>
        </div>
        <p className="text-xs text-fg-muted">{item.description}</p>
        <PlatformBadges item={item} />
        {item.unavailableReason ? (
          <p className="text-xs text-fg-muted">{item.unavailableReason}</p>
        ) : null}
      </div>
      <Switch
        aria-label={`启用 ${item.name} 的优雅关机`}
        checked={checked}
        disabled={disabled}
        onCheckedChange={onCheckedChange}
      />
    </div>
  )
}

export interface GracefulProgramsDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  state: GracefulState | null
  pending: boolean
  /** 执行优雅关机期间锁定所有程序开关 */
  locked: boolean
  error: string | null
  onUpdate: (patch: GracefulUpdateRequest) => void
}

/** 优雅关机程序：固定预设清单、平台标识与筛选、逐程序启用开关。 */
export function GracefulProgramsDialog({
  open,
  onOpenChange,
  state,
  pending,
  locked,
  error,
  onUpdate,
}: GracefulProgramsDialogProps) {
  const [filter, setFilter] = useState<GracefulPlatformFilter>('all')

  // 每次打开弹窗重置为“全部”
  useEffect(() => {
    if (open) setFilter('all')
  }, [open])

  const items = state?.items ?? []
  const busy = pending || locked

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!locked) onOpenChange(next)
      }}
    >
      <DialogContent>
        <div className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>优雅关机程序</DialogTitle>
            <DialogDescription>
              选择在关机前执行优雅行为的程序，改动立即生效并保存。
            </DialogDescription>
          </DialogHeader>

          {locked ? (
            <Alert>
              <AlertDescription>正在执行优雅关机，暂不可修改程序设置。</AlertDescription>
            </Alert>
          ) : null}

          <Tabs
            value={filter}
            onValueChange={(value) => setFilter(value as GracefulPlatformFilter)}
            className="flex flex-col gap-2"
          >
            <TabsList aria-label="按平台筛选">
              {GRACEFUL_FILTER_OPTIONS.map((option) => (
                <TabsTrigger key={option.value} value={option.value} disabled={locked}>
                  {option.label}
                </TabsTrigger>
              ))}
            </TabsList>

            {GRACEFUL_FILTER_OPTIONS.map((option) => {
              const filtered = filterProgramsByPlatform(items, option.value)
              return (
                <TabsContent key={option.value} value={option.value}>
                  {filtered.length === 0 ? (
                    <p className="text-sm text-fg-muted">当前筛选下没有可控制的程序。</p>
                  ) : (
                    <Card className="divide-y divide-border overflow-hidden">
                      {filtered.map((item) => (
                        <ProgramRow
                          key={item.id}
                          item={item}
                          checked={state?.programs[item.id] ?? true}
                          disabled={busy || !item.supported || !item.available}
                          onCheckedChange={(checked) =>
                            onUpdate({ programs: { [item.id]: checked } })
                          }
                        />
                      ))}
                    </Card>
                  )}
                </TabsContent>
              )
            })}
          </Tabs>

          {error ? (
            <Alert variant="danger">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}

          <DialogFooter className="mt-0">
            <DialogClose asChild>
              <Button type="button" variant="outline" disabled={locked}>
                关闭
              </Button>
            </DialogClose>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  )
}
