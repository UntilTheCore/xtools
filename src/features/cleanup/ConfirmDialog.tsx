import { useEffect, useState } from 'react'
import { motion } from 'motion/react'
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
import { Label } from '@/components/ui/label'
import { Separator } from '@/components/ui/separator'
import { Switch } from '@/components/ui/switch'
import { formatBytes, formatCount } from '@/lib/format'
import { formatDirNames } from './cleanup-model'
import { DURATION, duration } from './motion'

export interface ConfirmDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  targetCount: number
  fileCount: number
  totalBytes: number
  /** 目录名过滤集合；空数组表示删除路径本身 */
  dirNames: string[]
  permanent: boolean
  onPermanentChange: (next: boolean) => void
  onConfirm: () => void
  reducedMotion: boolean
}

/** 二次确认：摘要 + 勾选确认 + 永久删除开关。 */
export function ConfirmDialog({
  open,
  onOpenChange,
  targetCount,
  fileCount,
  totalBytes,
  dirNames,
  permanent,
  onPermanentChange,
  onConfirm,
  reducedMotion,
}: ConfirmDialogProps) {
  const [checked, setChecked] = useState(false)
  const filterNames = formatDirNames(dirNames)

  // 每次打开都要求重新勾选
  useEffect(() => {
    if (open) setChecked(false)
  }, [open])

  const confirmLabel = permanent
    ? `我确认永久删除 ${formatCount(targetCount)} 项`
    : `我确认移入回收站 ${formatCount(targetCount)} 项`

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <motion.div
          initial={reducedMotion ? { opacity: 1 } : { opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: duration(reducedMotion, DURATION.base), ease: 'easeOut' }}
          className="flex flex-col gap-4"
        >
          <DialogHeader>
            <DialogTitle>确认执行清理</DialogTitle>
            <DialogDescription>
              {dirNames.length > 0
                ? `仅删除名称为 ${filterNames} 的目录，其余内容不受影响。`
                : '删除该路径及其全部内容。'}
            </DialogDescription>
          </DialogHeader>

          <dl className="flex flex-col gap-2 text-sm">
            <div className="flex items-center justify-between gap-4">
              <dt className="text-fg-muted">目标项数</dt>
              <dd className="xt-num font-mono">{formatCount(targetCount)}</dd>
            </div>
            {dirNames.length > 0 ? (
              <div className="flex items-center justify-between gap-4">
                <dt className="text-fg-muted">目录内容</dt>
                <dd className="text-xs text-fg-muted">未预扫描，执行时再处理</dd>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between gap-4">
                  <dt className="text-fg-muted">文件总数</dt>
                  <dd className="xt-num font-mono">{formatCount(fileCount)}</dd>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <dt className="text-fg-muted">总大小</dt>
                  <dd className="xt-num font-mono">{formatBytes(totalBytes)}</dd>
                </div>
              </>
            )}
            <div className="flex items-center justify-between gap-4">
              <dt className="text-fg-muted">删除方式</dt>
              <dd>{permanent ? '永久删除' : '移入回收站'}</dd>
            </div>
          </dl>

          <Separator />

          <div className="flex items-center justify-between gap-4">
            <Label htmlFor="cleanup-confirm-permanent">永久删除</Label>
            <Switch
              id="cleanup-confirm-permanent"
              checked={permanent}
              onCheckedChange={onPermanentChange}
            />
          </div>

          {permanent ? (
            <Alert variant="danger">
              <AlertDescription>永久删除不可恢复</AlertDescription>
            </Alert>
          ) : (
            <Alert variant="default">
              <AlertDescription>
                项目将移入系统回收站，可在回收站中恢复；此模式下不应用跳过后缀规则。
              </AlertDescription>
            </Alert>
          )}

          <div className="flex items-center gap-2">
            <Checkbox
              id="cleanup-confirm-check"
              checked={checked}
              onCheckedChange={(value) => setChecked(value === true)}
            />
            <Label htmlFor="cleanup-confirm-check" className="font-normal">
              {confirmLabel}
            </Label>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              取消
            </Button>
            <Button variant={permanent ? 'danger' : 'default'} disabled={!checked} onClick={onConfirm}>
              {permanent ? '永久删除' : '移入回收站'}
            </Button>
          </DialogFooter>
        </motion.div>
      </DialogContent>
    </Dialog>
  )
}
