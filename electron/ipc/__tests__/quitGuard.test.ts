import { describe, expect, it } from 'vitest'
import {
  computeTargetPercent,
  createQuitGuard,
  type QuitGuardActive,
  type QuitGuardDeps,
  type QuitGuardProgress,
} from '../quitGuardCore'

interface Harness {
  guard: ReturnType<typeof createQuitGuard>
  makeActive: (taskId: string, progress?: Partial<QuitGuardProgress>) => QuitGuardActive
  events: string[]
  sent: QuitGuardProgress[]
  active: QuitGuardActive | null
  setActive: (active: QuitGuardActive | null) => void
  finishDelete: () => void
  fireTimeout: () => void
  setNativeConfirm: (value: boolean) => void
  waitForQuit: () => Promise<void>
  deps: QuitGuardDeps
}

function harness(options: { done?: Promise<void> } = {}): Harness {
  const events: string[] = []
  const sent: QuitGuardProgress[] = []
  let active: QuitGuardActive | null = null
  let native = false
  let timer: (() => void) | null = null
  let doneResolve!: () => void
  const done = options.done ?? new Promise<void>((resolve) => { doneResolve = resolve })

  const makeActive = (taskId: string, progress: Partial<QuitGuardProgress> = {}): QuitGuardActive => ({
    taskId,
    done,
    cancel: () => events.push('cancel'),
    sendQuitConfirm: (value) => {
      sent.push(value)
      events.push('send')
    },
    getProgress: () => ({
      totalTargets: 4,
      finishedTargets: 1,
      percent: 25,
      ...progress,
    }),
  })

  const deps: QuitGuardDeps = {
    getActive: () => active,
    showWindow: () => events.push('show'),
    nativeConfirm: () => {
      events.push('native')
      return native
    },
    proceedQuit: () => events.push('quit'),
    startTimer: (callback) => {
      timer = callback
      events.push('timer')
      return 1
    },
    clearTimer: () => events.push('clearTimer'),
    waitForCancel: (waitDone) =>
      Promise.race([waitDone, new Promise<void>((resolve) => setTimeout(resolve, 20))]),
    timeoutMs: 3000,
  }

  return {
    guard: createQuitGuard(deps),
    makeActive,
    events,
    sent,
    get active() {
      return active
    },
    setActive(value: QuitGuardActive | null) {
      active = value
    },
    finishDelete() {
      doneResolve()
    },
    fireTimeout() {
      timer?.()
    },
    setNativeConfirm(value: boolean) {
      native = value
    },
    waitForQuit() {
      return new Promise((resolve, reject) => {
        const deadline = Date.now() + 500
        const check = () => {
          if (events.includes('quit')) return resolve()
          if (Date.now() > deadline) return reject(new Error(`quit not fired: ${JSON.stringify(events)}`))
          setTimeout(check, 0)
        }
        check()
      })
    },
    deps,
  }
}

describe('computeTargetPercent', () => {
  it('按目标项数计算并封顶', () => {
    expect(computeTargetPercent(1, 4)).toBe(25)
    expect(computeTargetPercent(4, 4)).toBe(100)
    expect(computeTargetPercent(5, 4)).toBe(100)
    expect(computeTargetPercent(0, 0)).toBe(0)
    expect(computeTargetPercent(Number.NaN, 4)).toBe(0)
  })
})

describe('createQuitGuard 退出确认闸门', () => {
  it('没有进行中的删除时不拦截退出', () => {
    const h = harness()
    expect(h.guard.request()).toBe(false)
    expect(h.events).toEqual([])
  })

  it('有进行中的删除时恢复窗口、发送进度并拦截退出', () => {
    const h = harness()
    h.setActive(h.makeActive('task-1'))

    expect(h.guard.request()).toBe(true)

    expect(h.events.slice(0, 3)).toEqual(['show', 'timer', 'send'])
    expect(h.sent[0]).toMatchObject({
      taskId: 'task-1',
      totalTargets: 4,
      finishedTargets: 1,
      percent: 25,
    })
    expect(h.guard.pending()).toBe(true)
  })

  it('答复 quit：取消删除并等待收尾后放行退出', async () => {
    const h = harness()
    h.setActive(h.makeActive('task-1'))
    h.guard.request()

    h.guard.reply({ taskId: 'task-1', action: 'quit' })

    expect(h.events).toContain('cancel')
    expect(h.events).toContain('clearTimer')
    await h.waitForQuit()
    expect(h.events).toContain('quit')
    expect(h.guard.pending()).toBe(false)
  })

  it('答复 stay：取消本次退出，不取消删除', () => {
    const h = harness()
    h.setActive(h.makeActive('task-1'))
    h.guard.request()

    h.guard.reply({ taskId: 'task-1', action: 'stay' })

    expect(h.events).not.toContain('cancel')
    expect(h.events).not.toContain('quit')
    expect(h.guard.pending()).toBe(false)
  })

  it('忽略 taskId 不匹配或重复的答复', () => {
    const h = harness()
    h.setActive(h.makeActive('task-1'))
    h.guard.request()

    h.guard.reply({ taskId: 'other', action: 'quit' })
    expect(h.events).not.toContain('cancel')
    expect(h.guard.pending()).toBe(true)

    h.guard.reply({ taskId: 'task-1', action: 'stay' })
    h.guard.reply({ taskId: 'task-1', action: 'quit' })
    expect(h.events).not.toContain('cancel')
  })

  it('超时未答复：原生弹窗确认后取消删除并退出', async () => {
    const h = harness()
    h.setActive(h.makeActive('task-1'))
    h.setNativeConfirm(true)
    h.guard.request()

    h.fireTimeout()
    expect(h.events).toContain('native')
    expect(h.events).toContain('cancel')
    await h.waitForQuit()
    expect(h.events).toContain('quit')
  })

  it('超时未答复且原生弹窗取消：留在应用内', () => {
    const h = harness()
    h.setActive(h.makeActive('task-1'))
    h.setNativeConfirm(false)
    h.guard.request()

    h.fireTimeout()

    expect(h.events).toContain('native')
    expect(h.events).not.toContain('cancel')
    expect(h.events).not.toContain('quit')
    expect(h.guard.pending()).toBe(false)
  })

  it('删除恰好结束时超时兜底不再放行退出', () => {
    const h = harness()
    h.setActive(h.makeActive('task-1'))
    h.setNativeConfirm(true)
    h.guard.request()
    h.setActive(null)

    h.fireTimeout()

    expect(h.events).not.toContain('native')
    expect(h.events).not.toContain('quit')
    expect(h.guard.pending()).toBe(false)
  })

  it('重复触发退出确认时保持同一份请求', () => {
    const h = harness()
    h.setActive(h.makeActive('task-1'))
    h.guard.request()
    h.guard.request()

    expect(h.sent).toHaveLength(1)
  })
})
