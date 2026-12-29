import { AnimatePresence, motion } from 'motion/react'
import { APP_CHANNELS, type AppInfo } from '@shared/app-ipc'
import type { CleanupDeleteResult } from '@shared/cleanup-ipc'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Section } from '@/components/ui/section'
import { invoke } from '@/lib/ipc'
import { formatBytes, formatCount } from '@/lib/format'
import { summarizeRecycleItems, type ResultSummary } from './cleanup-model'
import { listItemMotion } from './motion'
import { StatusTag } from './StatusIcon'

const MAX_ERRORS = 3

export interface ResultPanelProps {
  result: CleanupDeleteResult
  summary: ResultSummary
  /** 本次执行是否为永久删除；回收站模式下主进程不返回文件计数 */
  permanent: boolean
  appInfo: AppInfo | null
  runError: string | null
  retryDisabled: boolean
  onRetry: () => void
  reducedMotion: boolean
}

/** 结果区：统计、逐项状态与错误摘要、重试失败项、提权引导。 */
export function ResultPanel({
  result,
  summary,
  permanent,
  appInfo,
  runError,
  retryDisabled,
  onRetry,
  reducedMotion,
}: ResultPanelProps) {
  const canRelaunch = appInfo?.platform === 'win32' && appInfo.canRelaunchAsAdmin
  const isMac = appInfo?.platform === 'darwin'
  const recycle = summarizeRecycleItems(result.items)

  return (
    <Section
      title="执行结果"
      description={result.canceled ? '执行已取消，已删除的内容未回滚。' : '本次执行已完成。'}
      actions={
        <Button
          variant="outline"
          size="sm"
          onClick={onRetry}
          disabled={retryDisabled || summary.retryPaths.length === 0}
        >
          重试失败项（{formatCount(summary.retryPaths.length)}）
        </Button>
      }
      bodyClassName="flex flex-col gap-3"
    >
      {permanent ? (
        <dl className="grid grid-cols-1 gap-x-8 gap-y-0 sm:grid-cols-2">
          <StatRow label="已删除文件" value={formatCount(summary.deletedFiles)} unit="个" />
          <StatRow label="已跳过文件" value={formatCount(summary.skippedFiles)} unit="个" />
          <StatRow label="失败文件" value={formatCount(summary.failedFiles)} unit="个" />
          <StatRow label="释放大小" value={formatBytes(summary.freedBytes)} />
        </dl>
      ) : (
        <dl className="grid grid-cols-1 gap-x-8 gap-y-0 sm:grid-cols-2">
          <StatRow label="已移入回收站" value={formatCount(recycle.trashedItems)} unit="项" />
          <StatRow label="已移入文件" value={formatCount(recycle.trashedFiles)} unit="个" />
          <StatRow label="失败" value={formatCount(recycle.failedItems)} unit="项" />
          <StatRow label="已移入大小" value={formatBytes(recycle.trashedBytes)} />
        </dl>
      )}

      {runError ? (
        <Alert variant="danger">
          <AlertTitle>执行中断</AlertTitle>
          <AlertDescription className="font-mono text-xs">{runError}</AlertDescription>
        </Alert>
      ) : null}

      {result.needsElevation ? (
        <Alert variant="warning">
          <AlertTitle>需要管理员权限</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
            <span>
              {isMac
                ? '部分项目因权限不足失败，请在系统弹出的授权窗口中确认后重试。'
                : '部分项目因权限不足失败，可提权后重试失败项。'}
            </span>
            {canRelaunch ? (
              <Button
                size="sm"
                onClick={() => {
                  void invoke(APP_CHANNELS.relaunchAsAdmin).catch(() => {
                    // 用户取消授权或重启失败时保持当前界面
                  })
                }}
              >
                以管理员身份重启 xtools
              </Button>
            ) : null}
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="overflow-hidden rounded-md border border-border">
        <div className="hidden items-center gap-3 border-b border-border bg-surface-muted/60 px-3 py-1.5 text-[11px] text-fg-muted sm:flex">
          <span className="min-w-0 flex-1">路径</span>
          {permanent ? (
            <span className="w-40 shrink-0 text-right">删除 / 跳过 / 失败</span>
          ) : (
            <span className="w-40 shrink-0 text-right">处理结果</span>
          )}
          <span className="w-20 shrink-0 text-right">状态</span>
        </div>
        <ul className="xt-scroll flex max-h-80 flex-col divide-y divide-border overflow-auto">
          <AnimatePresence initial={false}>
            {result.items.map((item) => (
              <motion.li
                key={item.path}
                layout={!reducedMotion}
                {...listItemMotion(reducedMotion)}
                className="flex flex-col gap-1 px-3 py-2"
              >
                <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-3">
                  <span
                    className="min-w-0 flex-1 truncate font-mono text-xs text-fg"
                    title={item.path}
                  >
                    {item.path}
                  </span>
                  <span className="flex items-center gap-3 sm:contents">
                    <span className="xt-num min-w-0 flex-1 font-mono text-xs text-fg-muted sm:flex-none sm:shrink-0 sm:w-40 sm:text-right">
                      {permanent ? (
                        <>
                          {formatCount(item.deletedFiles)} / {formatCount(item.skippedFiles)} /{' '}
                          {formatCount(item.failedFiles)}
                        </>
                      ) : item.status === 'done' ? (
                        <>
                          {formatCount(item.deletedFiles)} 个文件 · {formatBytes(item.freedBytes)}
                        </>
                      ) : (
                        '—'
                      )}
                    </span>
                    <span className="flex shrink-0 justify-end sm:w-20">
                      <StatusTag status={item.status} reducedMotion={reducedMotion} />
                    </span>
                  </span>
                </div>
                {item.errors.length > 0 ? (
                  <ul className="flex flex-col gap-0.5 pl-1">
                    {item.errors.slice(0, MAX_ERRORS).map((message, index) => (
                      <li key={`${item.path}-${index}`} className="truncate font-mono text-xs text-danger">
                        {message}
                      </li>
                    ))}
                    {item.errors.length > MAX_ERRORS ? (
                      <li className="text-xs text-fg-muted">
                        另有 {formatCount(item.errors.length - MAX_ERRORS)} 条错误
                      </li>
                    ) : null}
                  </ul>
                ) : null}
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      </div>
    </Section>
  )
}

function StatRow({ label, value, unit }: { label: string; value: string; unit?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-border py-1.5">
      <dt className="text-xs text-fg-muted">{label}</dt>
      <dd className="xt-num font-mono text-sm text-fg">
        {value}
        {unit ? <span className="ml-1 text-xs text-fg-muted">{unit}</span> : null}
      </dd>
    </div>
  )
}
