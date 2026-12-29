import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'

export interface ImmediateShutdownDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** 仅 Windows 提供本次强制关闭选项 */
  forceSupported: boolean
  force: boolean
  pending: boolean
  onForceChange: (force: boolean) => void
  onConfirm: (force: boolean) => void
}

/** 二次确认：立即执行一次关机流程，强制选项仅对本次生效。 */
export function ImmediateShutdownDialog({
  open,
  onOpenChange,
  forceSupported,
  force,
  pending,
  onForceChange,
  onConfirm,
}: ImmediateShutdownDialogProps) {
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
            <DialogTitle>确认立即关机</DialogTitle>
            <DialogDescription>
              确认后立即关闭计算机，未保存的工作可能丢失。
            </DialogDescription>
          </DialogHeader>

          <Alert variant="danger">
            <span>系统接受后无法从 xtools 撤销。</span>
          </Alert>

          {forceSupported ? (
            <div className="flex items-start justify-between gap-4">
              <div className="flex min-w-0 flex-col gap-1">
                <Label htmlFor="immediate-shutdown-force">强制关闭未响应程序</Label>
                <span className="text-xs text-fg-muted">
                  仅对本次立即关机关效；如已启用，关机前仍会执行优雅准备，开启后可能丢弃未保存数据。
                </span>
              </div>
              <Switch
                id="immediate-shutdown-force"
                checked={forceSupported ? force : false}
                disabled={pending}
                onCheckedChange={onForceChange}
              />
            </div>
          ) : null}

          <DialogFooter className="flex-wrap">
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() => onOpenChange(false)}
            >
              取消
            </Button>
            <Button
              type="button"
              variant="danger"
              disabled={pending}
              onClick={() => onConfirm(forceSupported ? force : false)}
            >
              立即关机
            </Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  )
}
