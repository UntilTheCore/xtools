import type { KeyboardEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'
import { SpinnerIcon } from './PortGlyphs'
import type { PortInputCheck } from './ports-logic'

const INPUT_ID = 'ports-port-input'
const ERROR_ID = 'ports-port-error'

export interface PortInputBarProps {
  value: string
  check: PortInputCheck
  recentPorts: number[]
  scanning: boolean
  onChange: (value: string) => void
  onScan: () => void
  onPickRecent: (port: number) => void
}

/** 端口输入：1–65535 校验、停止输入 300ms 后自动扫描、回车 / 按钮立即扫描、最近 5 个端口。 */
export function PortInputBar({
  value,
  check,
  recentPorts,
  scanning,
  onChange,
  onScan,
  onPickRecent,
}: PortInputBarProps) {
  const invalid = check.kind === 'invalid'
  const activePort = check.kind === 'valid' ? check.port : null

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter') return
    event.preventDefault()
    onScan()
  }

  return (
    <section className="overflow-hidden rounded-lg border border-border bg-surface">
      <div className="flex flex-wrap items-end gap-3 px-4 py-3">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <Label htmlFor={INPUT_ID}>端口号</Label>
          <div className="flex items-start gap-2">
            <Input
              id={INPUT_ID}
              value={value}
              onChange={(event) => onChange(event.target.value)}
              onKeyDown={onKeyDown}
              inputMode="numeric"
              pattern="[0-9]*"
              autoComplete="off"
              spellCheck={false}
              placeholder="例如 3000"
              aria-invalid={invalid}
              aria-describedby={invalid ? ERROR_ID : undefined}
              className="xt-num w-48 font-mono"
            />
            <Button onClick={onScan} disabled={check.kind !== 'valid' || scanning}>
              {scanning ? (
                <SpinnerIcon size={14} className="animate-spin motion-reduce:animate-none" />
              ) : null}
              {scanning ? '扫描中…' : '扫描端口'}
            </Button>
          </div>
          {invalid ? (
            <p id={ERROR_ID} className="text-xs text-danger">
              {check.message}
            </p>
          ) : (
            <p className="text-xs text-fg-muted">停止输入后自动扫描，或按回车立即扫描。</p>
          )}
        </div>

        {recentPorts.length > 0 ? (
          <div className="flex flex-col gap-1">
            <span className="text-xs text-fg-muted">最近查询</span>
            <div className="flex flex-wrap items-center gap-1.5">
              {recentPorts.map((port) => (
                <button
                  key={port}
                  type="button"
                  onClick={() => onPickRecent(port)}
                  aria-label={`扫描端口 ${port}`}
                  className={cn(
                    'xt-num rounded border px-2 py-1 font-mono text-xs outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring',
                    port === activePort
                      ? 'border-accent/40 bg-accent/10 text-accent-text'
                      : 'border-border bg-surface text-fg hover:bg-surface-muted',
                  )}
                >
                  {port}
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </section>
  )
}
