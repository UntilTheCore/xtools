import { formatRemaining } from '@shared/shutdown-format'
import { Alert, AlertDescription } from '@/components/ui/alert'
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

export interface ShutdownConfirmDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** 已冻结的计划执行时刻，避免弹窗停留导致时间漂移 */
  scheduledAt: number
  force: boolean
  /** 优雅关机摘要；非 Windows 平台传 null 时不展示该行 */
  gracefulText: string | null
  pending: boolean
  onConfirm: () => void
}

/** 二次确认：展示关机时刻与剩余时间，打开即可确认。 */
export function ShutdownConfirmDialog({
  open,
  onOpenChange,
  scheduledAt,
  force,
  gracefulText,
  pending,
  onConfirm,
}: ShutdownConfirmDialogProps) {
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
            <DialogTitle>确认安排定时关机</DialogTitle>
            <DialogDescription>
              到点后 xtools 将关闭计算机，未保存的工作可能丢失。
            </DialogDescription>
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
            <div className="flex items-center justify-between gap-4">
              <dt className="text-fg-muted">强制关闭未响应程序</dt>
              <dd>{force ? '开启' : '关闭'}</dd>
            </div>
            {gracefulText !== null ? (
              <div className="flex items-start justify-between gap-4">
                <dt className="shrink-0 text-fg-muted">优雅关机</dt>
                <dd className="text-right">{gracefulText}</dd>
              </div>
            ) : null}
          </dl>

          {force ? (
            <Alert variant="danger">
              <AlertDescription>强制关闭会丢弃未保存的数据</AlertDescription>
            </Alert>
          ) : (
            <Alert>
              <AlertDescription>未保存工作的应用可能阻止关机。</AlertDescription>
            </Alert>
          )}

          <DialogFooter>
            <Button variant="outline" disabled={pending} onClick={() => onOpenChange(false)}>
              取消
            </Button>
            <Button variant="danger" disabled={pending} onClick={onConfirm}>
              {pending ? '正在安排…' : '确认安排'}
            </Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  )
}
