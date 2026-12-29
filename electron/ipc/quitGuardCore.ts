/**
 * 删除进行中退出应用的确认闸门（纯逻辑，不依赖 Electron，便于注入测试）。
 *
 * 交互：
 * - `request()`：`before-quit` 调用。没有进行中的删除返回 false（正常退出）；
 *   有进行中的删除则恢复窗口、向渲染进程发出退出确认请求，返回 true（拦截本次退出）。
 * - `reply({ taskId, action })`：渲染进程的答复。
 *   - `quit`：取消删除、等待删除循环收尾（最多 1.5 秒），然后放行退出；
 *   - `stay`：取消本次退出，删除继续。
 * - 超时未答复：调用 `nativeConfirm()` 兜底；确认则同 `quit`，否则同 `stay`。
 * - 删除恰好结束时放弃等待，不再触碰已结束的任务。
 */

export interface QuitGuardProgress {
  taskId: string
  totalTargets: number
  finishedTargets: number
  percent: number
}

export interface QuitGuardActive {
  taskId: string
  /** 发送退出确认请求（携带当前进度摘要） */
  sendQuitConfirm: (progress: QuitGuardProgress) => void
  /** 删除循环结束时 Promise resolve */
  done: Promise<void>
  /** 请求取消删除：删除在下一个文件边界停止 */
  cancel: () => void
  /** 读取当前进度（每次请求时取最新值） */
  getProgress?: () => Omit<QuitGuardProgress, 'taskId'>
}

export interface QuitGuardDeps {
  getActive: () => QuitGuardActive | null
  showWindow: () => void
  /** 原生弹窗兜底，返回是否确认退出 */
  nativeConfirm: () => boolean
  /** 放行退出（主进程置 isQuitting 并调用 app.quit） */
  proceedQuit: () => void
  startTimer: (callback: () => void, ms: number) => unknown
  clearTimer: (handle: unknown) => void
  /** 等待取消后的删除收尾；默认与删除 done 赛跑 1.5 秒 */
  waitForCancel: (done: Promise<void>, timeoutMs: number) => Promise<void>
  timeoutMs?: number
  cancelTimeoutMs?: number
}

export interface QuitGuardReply {
  taskId: string
  action: 'quit' | 'stay'
}

export interface QuitGuard {
  /** `before-quit` 调用：返回 true 表示已拦截本次退出 */
  request(): boolean
  /** 渲染进程答复退出确认 */
  reply(reply: QuitGuardReply): void
  /** 当前是否有待答复的退出确认（测试与调试用） */
  pending(): boolean
}

const DEFAULT_TIMEOUT_MS = 3000
const DEFAULT_CANCEL_TIMEOUT_MS = 1500

/** 等待取消后的删除收尾；超过 ms 后不再等待（避免阻塞退出）。 */
export function defaultWaitForCancel(done: Promise<void>, ms: number): Promise<void> {
  return Promise.race([done, new Promise<void>((resolve) => setTimeout(resolve, ms))])
}

/** 进度百分比：按目标项数（已完成 / 总目标数），封顶 0–100。 */
export function computeTargetPercent(finishedTargets: number, totalTargets: number): number {
  if (!Number.isFinite(finishedTargets) || !Number.isFinite(totalTargets) || totalTargets <= 0) {
    return 0
  }
  return Math.max(0, Math.min(100, Math.round((finishedTargets / totalTargets) * 100)))
}

export function createQuitGuard(deps: QuitGuardDeps): QuitGuard {
  const timeoutMs = deps.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const cancelTimeoutMs = deps.cancelTimeoutMs ?? DEFAULT_CANCEL_TIMEOUT_MS

  let pending: { taskId: string; timer: unknown } | null = null

  const settle = (): void => {
    if (!pending) return
    if (pending.timer !== null) deps.clearTimer(pending.timer)
    pending = null
  }

  const confirmQuit = (active: QuitGuardActive): void => {
    settle()
    active.cancel()
    const proceed = (): void => deps.proceedQuit()
    void deps.waitForCancel(active.done, cancelTimeoutMs).then(proceed, proceed)
  }

  const onTimeout = (taskId: string): void => {
    if (!pending || pending.taskId !== taskId) return
    const active = deps.getActive()
    if (!active || active.taskId !== taskId) {
      settle()
      return
    }
    if (deps.nativeConfirm()) confirmQuit(active)
    else settle()
  }

  return {
    request(): boolean {
      const active = deps.getActive()
      if (!active) return false
      deps.showWindow()
      if (pending && pending.taskId === active.taskId) return true
      settle()
      const state = { taskId: active.taskId, timer: null as unknown }
      pending = state
      state.timer = deps.startTimer(() => onTimeout(active.taskId), timeoutMs)
      const progress: Omit<QuitGuardProgress, 'taskId'> =
        active.getProgress?.() ?? {
          totalTargets: 0,
          finishedTargets: 0,
          percent: 0,
        }
      active.sendQuitConfirm({ taskId: active.taskId, ...progress })
      return true
    },

    reply(reply: QuitGuardReply): void {
      if (!pending) return
      if (reply.taskId !== pending.taskId) return
      const active = deps.getActive()
      if (!active || active.taskId !== reply.taskId) {
        settle()
        return
      }
      if (reply.action === 'quit') confirmQuit(active)
      else settle()
    },

    pending(): boolean {
      return pending !== null
    },
  }
}
