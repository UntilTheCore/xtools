import { motion } from 'motion/react'
import type { CleanupQuitConfirmRequest } from '@shared/cleanup-ipc'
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
import { describeProgressSummary } from './cleanup-model'
import { DURATION, duration } from './motion'

export interface QuitConfirmDialogProps {
  /** 主进程发来的退出确认请求；null 表示当前没有待确认的退出 */
  request: CleanupQuitConfirmRequest | null
  onReply: (action: 'quit' | 'stay') => void
  reducedMotion: boolean
}

/**
 * 删除进行中退出应用时的确认弹窗。
 *
 * 打开时展示当前删除进度；用户选择"继续退出"会取消删除并退出应用，
 * 选择"取消退出"或关闭弹窗则留在应用内，删除继续。
 */
export function QuitConfirmDialog({
  request,
  onReply,
  reducedMotion,
}: QuitConfirmDialogProps) {
  const open = request !== null

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onReply('stay')
      }}
    >
      <DialogContent>
        <motion.div
          initial={reducedMotion ? { opacity: 1 } : { opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: duration(reducedMotion, DURATION.base), ease: 'easeOut' }}
          className="flex flex-col gap-4"
        >
          <DialogHeader>
            <DialogTitle>正在删除文件</DialogTitle>
            <DialogDescription>
              文件删除仍在进行中，现在退出将取消本次删除，已删除的内容不会回滚。
            </DialogDescription>
          </DialogHeader>

          {request ? (
            <dl className="flex flex-col gap-2 text-sm">
              <div className="flex items-center justify-between gap-4">
                <dt className="text-fg-muted">当前进度</dt>
                <dd className="xt-num font-mono">
                  {describeProgressSummary({
                    percent: request.percent,
                    finishedTargets: request.finishedTargets,
                    totalTargets: request.totalTargets,
                    releasedBytes: 0,
                  })}
                </dd>
              </div>
            </dl>
          ) : null}

          <Alert variant="warning">
            <AlertDescription>继续退出会先取消正在进行的删除，再退出应用。</AlertDescription>
          </Alert>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onReply('stay')}>
              取消退出
            </Button>
            <Button type="button" variant="danger" onClick={() => onReply('quit')}>
              继续退出
            </Button>
          </DialogFooter>
        </motion.div>
      </DialogContent>
    </Dialog>
  )
}
