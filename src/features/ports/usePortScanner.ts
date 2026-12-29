import { useCallback, useRef, useState } from 'react'
import { PORTS_CHANNELS, type PortsScanResult } from '@shared/ports-ipc'
import { invoke } from '@/lib/ipc'

export type ScanStatus = 'idle' | 'scanning' | 'ready' | 'error'

export interface PortScanner {
  status: ScanStatus
  /** 最近一次请求的端口 */
  port: number | null
  result: PortsScanResult | null
  error: string | null
  /** 扫描指定端口；返回结果便于调用方据此给出后续提示 */
  scan: (port: number) => Promise<PortsScanResult | null>
  reset: () => void
}

function messageOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

/** 端口扫描状态：只保留最新一次请求的结果，避免过期响应覆盖新结果。 */
export function usePortScanner(): PortScanner {
  const [status, setStatus] = useState<ScanStatus>('idle')
  const [port, setPort] = useState<number | null>(null)
  const [result, setResult] = useState<PortsScanResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const requestIdRef = useRef(0)

  const scan = useCallback(async (nextPort: number): Promise<PortsScanResult | null> => {
    requestIdRef.current += 1
    const requestId = requestIdRef.current
    setPort(nextPort)
    setStatus('scanning')
    setError(null)

    try {
      const next = await invoke<PortsScanResult>(PORTS_CHANNELS.scan, { port: nextPort })
      if (requestIdRef.current === requestId) {
        setResult(next)
        setStatus('ready')
      }
      return next
    } catch (cause) {
      if (requestIdRef.current === requestId) {
        setResult(null)
        setError(messageOf(cause))
        setStatus('error')
      }
      return null
    }
  }, [])

  const reset = useCallback(() => {
    requestIdRef.current += 1
    setPort(null)
    setStatus('idle')
    setResult(null)
    setError(null)
  }, [])

  return { status, port, result, error, scan, reset }
}
