import { useEffect, useState } from 'react'
import { motion } from 'motion/react'
import type { PortProcess } from '@shared/ports-ipc'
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
import { requiresSystemDirConfirm } from './ports-logic'
import type { PortsMotion } from './ports-motion'

const CONFIRM_ID = 'ports-confirm-kill'
const SYSTEM_CONFIRM_ID = 'ports-confirm-system-dir'

export interface KillConfirmDialogProps {
  open: boolean
  port: number | null
  /** 将被结束的进程 */
  targets: PortProcess[]
  /** 由"全部解除"打开 */
  all: boolean
  pending: boolean
  motion: PortsMotion
  onOpenChange: (open: boolean) => void
  onConfirm: () => void
}

/** 二次确认：列出将被结束的进程；含系统目录进程时需要额外勾选。 */
export function KillConfirmDialog({
  open,
  port,
  targets,
  all,
  pending,
  motion: motionTokens,
  onOpenChange,
  onConfirm,
}: KillConfirmDialogProps) {
  const [confirmed, setConfirmed] = useState(false)
  const [systemConfirmed, setSystemConfirmed] = useState(false)
  const targetsKey = targets.map((target) => target.pid).join(',')
  const needsSystemConfirm = requiresSystemDirConfirm(targets)

  useEffect(() => {
    if (!open) return
    setConfirmed(false)
    setSystemConfirmed(false)
  }, [open, targetsKey])

  const canConfirm = confirmed && (!needsSystemConfirm || systemConfirmed) && !pending

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!pending) onOpenChange(next)
      }}
    >
      <DialogContent>
        <motion.div
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: motionTokens.base, ease: motionTokens.ease }}
          className="flex flex-col gap-3"
        >
          <DialogHeader>
            <DialogTitle>
              {all ? `确认解除端口 ${port} 的全部占用` : '确认结束进程'}
            </DialogTitle>
            <DialogDescription>
              将结束以下 {targets.length} 个进程。只结束目标进程本身，不结束其子进程树。
            </DialogDescription>
          </DialogHeader>

          <div className="overflow-hidden rounded-md border border-border">
            <div className="flex items-center gap-3 border-b border-border bg-surface-muted/60 px-3 py-1.5 text-[11px] text-fg-muted">
              <span className="min-w-0 flex-1">进程</span>
              <span className="w-16 shrink-0 text-right">PID</span>
            </div>
            <ul className="xt-scroll flex max-h-56 flex-col divide-y divide-border overflow-auto">
              {targets.map((target) => (
                <li key={target.pid} className="flex items-center gap-3 px-3 py-1.5 text-sm">
                  <span className="min-w-0 flex-1 truncate text-fg" title={target.name}>
                    {target.name}
                  </span>
                  {target.systemDir ? (
                    <span className="shrink-0 text-xs text-warning">系统目录</span>
                  ) : null}
                  <span className="xt-num w-16 shrink-0 text-right font-mono text-xs text-fg-muted">
                    {target.pid}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-2">
              <Checkbox
                id={CONFIRM_ID}
                checked={confirmed}
                disabled={pending}
                onCheckedChange={(value) => setConfirmed(value === true)}
              />
              <Label htmlFor={CONFIRM_ID}>我确认结束上述 {targets.length} 个进程</Label>
            </div>
            {needsSystemConfirm ? (
              <div className="flex items-center gap-2">
                <Checkbox
                  id={SYSTEM_CONFIRM_ID}
                  checked={systemConfirmed}
                  disabled={pending}
                  onCheckedChange={(value) => setSystemConfirmed(value === true)}
                />
                <Label htmlFor={SYSTEM_CONFIRM_ID}>我确认结束位于系统目录的进程</Label>
              </div>
            ) : null}
          </div>

          <DialogFooter>
            <Button variant="outline" disabled={pending} onClick={() => onOpenChange(false)}>
              取消
            </Button>
            <Button variant="danger" disabled={!canConfirm} onClick={onConfirm}>
              {pending ? '正在结束…' : '确认结束'}
            </Button>
          </DialogFooter>
        </motion.div>
      </DialogContent>
    </Dialog>
  )
}
