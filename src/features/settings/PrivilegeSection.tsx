import { useEffect, useRef, useState } from 'react'
import { APP_CHANNELS, type AppInfo } from '@shared/app-ipc'
import { Button } from '@/components/ui/button'
import { invoke } from '@/lib/ipc'
import { SettingsSection } from './SettingsSection'
import { PrivilegeIcon } from './StatusGlyphs'

/** 权限：显示当前权限级别，并在 Windows 上提供「以管理员身份重启 xtools」。 */
export function PrivilegeSection() {
  const [info, setInfo] = useState<AppInfo | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    invoke<AppInfo>(APP_CHANNELS.info)
      .then((next) => {
        if (!mounted.current) return
        setInfo(next)
        setError(null)
      })
      .catch(() => {
        if (mounted.current) setError('读取权限信息失败')
      })
    return () => {
      mounted.current = false
    }
  }, [])

  const relaunch = async () => {
    setBusy(true)
    setError(null)
    try {
      await invoke(APP_CHANNELS.relaunchAsAdmin)
    } catch {
      if (mounted.current) setError('以管理员身份重启失败（可能已取消授权）')
    } finally {
      if (mounted.current) setBusy(false)
    }
  }

  const elevated = info?.elevated === true
  const canRelaunch = info?.platform === 'win32' && info.canRelaunchAsAdmin && !info.elevated

  return (
    <SettingsSection title="权限" description="删除受保护文件或结束系统进程需要管理员权限。">
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <PrivilegeIcon elevated={elevated} />
            <span className="text-sm text-fg">
              当前权限：{info ? (elevated ? '管理员' : '普通权限') : '—'}
            </span>
          </div>
          {canRelaunch ? (
            <Button type="button" onClick={relaunch} disabled={busy}>
              {busy ? '正在重启…' : '以管理员身份重启 xtools'}
            </Button>
          ) : null}
        </div>

        {info && !info.canRelaunchAsAdmin ? (
          <p className="text-xs text-fg-muted">
            当前平台不支持重启提权；需要提权时会在操作时弹出系统授权窗口。
          </p>
        ) : null}
        {error ? <p className="text-xs text-danger">{error}</p> : null}
      </div>
    </SettingsSection>
  )
}
