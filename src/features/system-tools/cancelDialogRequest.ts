import { useSyncExternalStore } from 'react'

/** 待打开的"取消定时关机"确认弹窗请求（托盘菜单触发，应用内页面消费） */
let pending = false
const listeners = new Set<() => void>()

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function getSnapshot(): boolean {
  return pending
}

function emit(): void {
  for (const listener of listeners) listener()
}

/** 请求打开取消确认弹窗（通常先切换到系统工具页）。 */
export function requestCancelDialog(): void {
  if (pending) return
  pending = true
  emit()
}

/** 读取并清除待处理的请求；返回本次是否需要打开弹窗。 */
export function consumeCancelDialogRequest(): boolean {
  if (!pending) return false
  pending = false
  emit()
  return true
}

/** 订阅是否存在待处理的取消弹窗请求。 */
export function usePendingCancelDialog(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot)
}
