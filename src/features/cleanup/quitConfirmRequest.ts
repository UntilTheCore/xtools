import { useSyncExternalStore } from 'react'
import type { CleanupQuitConfirmRequest } from '@shared/cleanup-ipc'

/**
 * 删除进行中的"退出确认"请求（主进程发来，应用内弹窗消费）。
 *
 * 主进程在 before-quit 时恢复窗口并发出 openQuitConfirm 事件；
 * AppShell 订阅后切到清理页并写入请求，清理页的 QuitConfirmDialog 展示并回复。
 * 弹窗关闭或用户选择后清除请求。
 */
let pending: CleanupQuitConfirmRequest | null = null
const listeners = new Set<() => void>()

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function getSnapshot(): CleanupQuitConfirmRequest | null {
  return pending
}

function emit(): void {
  for (const listener of listeners) listener()
}

/** 写入退出确认请求；重复请求以最新一次为准。 */
export function requestQuitConfirm(request: CleanupQuitConfirmRequest): void {
  pending = request
  emit()
}

/** 读取并清除待处理的退出确认请求。 */
export function consumeQuitConfirmRequest(): CleanupQuitConfirmRequest | null {
  const current = pending
  if (current === null) return null
  pending = null
  emit()
  return current
}

/** 读取当前待处理的退出确认请求（不清除）。 */
export function getQuitConfirmRequest(): CleanupQuitConfirmRequest | null {
  return pending
}

/** 订阅是否存在待处理的退出确认请求。 */
export function usePendingQuitConfirm(): CleanupQuitConfirmRequest | null {
  return useSyncExternalStore(subscribe, getSnapshot)
}
