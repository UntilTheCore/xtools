import { formatRemaining } from '@shared/shutdown-format'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { formatTargetTime } from './shutdownLogic'

export interface CancelShutdownDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** 当前任务的关机时刻 */
  scheduledAt: number
  pending: boolean
  onConfirm: () => void
}

/** 二次确认：取消已安排的定时关机。 */
export function CancelShutdownDialog({
  open,
  onOpenChange,
  scheduledAt,
  pending,
  onConfirm,
}: CancelShutdownDialogProps) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!pending) onOpenChange(next)
      }}
    >
      <DialogContent>
        <div className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>确认取消定时关机</DialogTitle>
            <DialogDescription>取消后，到点将不再自动关机。</DialogDescription>
          </DialogHeader>

          <dl className="flex flex-col gap-2 text-sm">
            <div className="flex items-center justify-between gap-4">
              <dt className="text-fg-muted">关机时刻</dt>
              <dd className="font-mono">{formatTargetTime(scheduledAt, Date.now())}</dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-fg-muted">剩余时间</dt>
              <dd className="font-mono">{formatRemaining(scheduledAt - Date.now())}</dd>
            </div>
          </dl>

          <DialogFooter>
            <Button variant="outline" disabled={pending} onClick={() => onOpenChange(false)}>
              保留任务
            </Button>
            <Button variant="danger" disabled={pending} onClick={onConfirm}>
              {pending ? '正在取消…' : '确认取消'}
            </Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  )
}
