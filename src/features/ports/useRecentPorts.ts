import { useCallback, useEffect, useRef, useState } from 'react'
import { SETTINGS_CHANNELS, type Settings } from '@shared/settings-ipc'
import { invoke } from '@/lib/ipc'
import { isSamePortList, normalizeRecentPorts, pushRecentPort } from './ports-logic'

export interface RecentPorts {
  /** 最近查询过的端口，最新在前 */
  ports: number[]
  /** 记录一次扫描过的端口并持久化到设置 */
  remember: (port: number) => void
}

/** 最近 5 个端口：读取自 `settings.recentPorts`，新增时通过 `xtools:settings:update` 写回。 */
export function useRecentPorts(): RecentPorts {
  const [ports, setPorts] = useState<number[]>([])
  const portsRef = useRef<number[]>([])

  useEffect(() => {
    let active = true
    invoke<Settings>(SETTINGS_CHANNELS.get)
      .then((settings) => {
        if (!active) return
        const next = normalizeRecentPorts(settings.recentPorts)
        portsRef.current = next
        setPorts(next)
      })
      .catch(() => {
        // 读取设置失败时保持空列表
      })
    return () => {
      active = false
    }
  }, [])

  const remember = useCallback((port: number) => {
    const next = pushRecentPort(portsRef.current, port)
    if (isSamePortList(next, portsRef.current)) return
    portsRef.current = next
    setPorts(next)
    void invoke(SETTINGS_CHANNELS.update, { recentPorts: next }).catch(() => {
      // 写入失败仅影响本次会话的持久化
    })
  }, [])

  return { ports, remember }
}
