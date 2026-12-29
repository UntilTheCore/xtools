import { useEffect, useState } from 'react'
import { APP_CHANNELS, type AppInfo } from '@shared/app-ipc'
import { invoke } from '@/lib/ipc'
import { PrivilegeIcon } from '@/features/settings/StatusGlyphs'

const PLATFORM_LABELS: Partial<Record<NodeJS.Platform, string>> = {
  win32: 'Windows',
  darwin: 'macOS',
  linux: 'Linux',
}

/** 底部状态栏：常显当前权限级别、平台与版本。 */
export function StatusBar() {
  const [info, setInfo] = useState<AppInfo | null>(null)

  useEffect(() => {
    let active = true
    invoke<AppInfo>(APP_CHANNELS.info)
      .then((next) => {
        if (active) setInfo(next)
      })
      .catch(() => {
        // 读取失败时状态栏显示占位符
      })
    return () => {
      active = false
    }
  }, [])

  const elevated = info?.elevated === true

  return (
    <footer className="flex h-8 shrink-0 items-center gap-4 overflow-hidden border-t border-border bg-surface-muted px-3 text-xs whitespace-nowrap text-fg-muted md:px-4">
      <span className="flex items-center gap-1.5">
        <PrivilegeIcon elevated={elevated} size={14} />
        <span className="hidden sm:inline">权限：</span>
        <span className={elevated ? 'text-success-text' : undefined}>
          {info ? (elevated ? '管理员' : '普通权限') : '—'}
        </span>
      </span>
      <span className="h-3 w-px shrink-0 bg-border" aria-hidden="true" />
      <span className="hidden sm:inline">
        平台：{info ? (PLATFORM_LABELS[info.platform] ?? info.platform) : '—'}
      </span>
      <span className="font-mono sm:hidden">
        {info ? (PLATFORM_LABELS[info.platform] ?? info.platform) : '—'}
      </span>
      <span className="ml-auto font-mono">版本 v{info?.appVersion ?? '—'}</span>
    </footer>
  )
}
