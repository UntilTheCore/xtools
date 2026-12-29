import type { ReactNode } from 'react'
import type { PortProcess } from '@shared/ports-ipc'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  ConnectionStateIcon,
  ElevationIcon,
  LockIcon,
  ProcessPlaceholderIcon,
  WarningIcon,
} from './PortGlyphs'
import { summarizeConnections } from './ports-logic'

function ProcessTag({
  tone,
  icon,
  children,
}: {
  tone: 'warning' | 'muted'
  icon: ReactNode
  children: ReactNode
}) {
  return (
    <Badge variant={tone === 'warning' ? 'warning' : 'default'} className="gap-1">
      {icon}
      {children}
    </Badge>
  )
}

export interface ProcessRowProps {
  process: PortProcess
  /** 正在结束进程时禁用操作 */
  pending: boolean
  onRequestKill: (process: PortProcess) => void
}

/** 单个占用进程：图标、名称、PID、协议 / 状态、本地与远程地址。 */
export function ProcessRow({ process, pending, onRequestKill }: ProcessRowProps) {
  const summary = summarizeConnections(process.connections)

  return (
    <div className="flex flex-col gap-2 px-4 py-3">
      <div className="flex items-start gap-3">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded border border-border bg-surface-muted text-fg-muted">
          {process.iconDataUrl ? (
            <img src={process.iconDataUrl} alt="" className="h-5 w-5" />
          ) : (
            <ProcessPlaceholderIcon size={18} />
          )}
        </div>

        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="truncate text-sm font-medium text-fg" title={process.name}>
              {process.name}
            </span>
            {process.needsElevationForInfo ? (
              <ProcessTag tone="warning" icon={<ElevationIcon size={12} />}>
                需提权
              </ProcessTag>
            ) : null}
            {process.systemDir ? (
              <ProcessTag tone="warning" icon={<WarningIcon size={12} />}>
                系统目录
              </ProcessTag>
            ) : null}
            {process.blocked ? (
              <ProcessTag tone="muted" icon={<LockIcon size={12} />}>
                受保护
              </ProcessTag>
            ) : null}
          </div>
          {process.exePath ? (
            <span className="truncate font-mono text-xs text-fg-muted" title={process.exePath}>
              {process.exePath}
            </span>
          ) : null}
        </div>

        <span className="xt-num w-20 shrink-0 text-right font-mono text-xs text-fg-muted">
          {process.pid}
        </span>

        <div className="flex w-20 shrink-0 justify-end">
          <Button
            size="sm"
            variant="outline"
            disabled={process.blocked || pending}
            onClick={() => onRequestKill(process)}
          >
            解除占用
          </Button>
        </div>
      </div>

      {process.blocked && process.blockedReason ? (
        <p className="flex items-center gap-1.5 text-xs text-fg-muted">
          <LockIcon size={12} className="shrink-0" />
          {process.blockedReason}
        </p>
      ) : null}

      <div className="flex flex-col gap-1 rounded-md border border-border bg-surface-muted/40 px-3 py-2">
        <span className="xt-num text-xs text-fg-muted">
          {summary.count} 条连接{summary.label ? ` · ${summary.label}` : ''}
        </span>
        <ul className="flex flex-col gap-1">
          {process.connections.map((connection, index) => (
            <li
              key={`${connection.protocol}-${connection.state}-${connection.localAddress}-${connection.remoteAddress ?? ''}-${index}`}
              className="flex flex-wrap items-center gap-2 text-xs"
            >
              <ConnectionStateIcon
                state={connection.state}
                size={12}
                className="shrink-0 text-fg-muted"
              />
              <span className="font-mono text-fg-muted">
                {connection.localAddress}
                {connection.remoteAddress ? (
                  <>
                    <span aria-hidden="true"> → </span>
                    <span className="text-fg">{connection.remoteAddress}</span>
                  </>
                ) : null}
              </span>
              <span className="font-mono text-fg">{connection.protocol}</span>
              <span className="font-mono text-fg-muted">{connection.state}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
