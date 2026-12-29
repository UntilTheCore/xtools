import { useEffect, useState } from 'react'
import { APP_CHANNELS, type AppInfo } from '@shared/app-ipc'
import { invoke } from '@/lib/ipc'

/**
 * 当前应用信息（平台 / 权限级别 / 是否支持以管理员身份重启）。
 * 页面挂载时读取一次，保证首次扫描之前页头就能显示权限级别。
 */
export function useAppInfo(): AppInfo | null {
  const [info, setInfo] = useState<AppInfo | null>(null)

  useEffect(() => {
    let active = true
    invoke<AppInfo>(APP_CHANNELS.info)
      .then((next) => {
        if (active) setInfo(next)
      })
      .catch(() => {
        // 读取失败时页头回退为"未知"，扫描完成后由扫描结果刷新
      })
    return () => {
      active = false
    }
  }, [])

  return info
}
