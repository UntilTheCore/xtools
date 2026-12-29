import { describe, expect, it } from 'vitest'
import type { AppInfo } from '@shared/app-ipc'
import type { KillOutcome, PortConnection, PortProcess } from '@shared/ports-ipc'
import {
  RECENT_PORTS_LIMIT,
  checkPortInput,
  formatConnectionAddresses,
  formatElevationLabel,
  isSamePortList,
  killableProcesses,
  needsElevationBanner,
  needsGuardianHint,
  normalizeRecentPorts,
  pushRecentPort,
  requiresSystemDirConfirm,
  resolveElevation,
  summarizeConnections,
  toKillFeedback,
  toKillFeedbackList,
} from './ports-logic'

function connection(overrides: Partial<PortConnection> = {}): PortConnection {
  return {
    pid: 100,
    protocol: 'TCP',
    state: 'LISTEN',
    localAddress: '0.0.0.0:3000',
    ...overrides,
  }
}

function processInfo(overrides: Partial<PortProcess> = {}): PortProcess {
  return {
    pid: 100,
    name: 'node.exe',
    needsElevationForInfo: false,
    blocked: false,
    systemDir: false,
    connections: [connection()],
    ...overrides,
  }
}

function outcome(overrides: Partial<KillOutcome> = {}): KillOutcome {
  return {
    pid: 100,
    name: 'node.exe',
    status: 'terminated',
    needsElevation: false,
    ...overrides,
  }
}

describe('checkPortInput', () => {
  it('treats blank input as empty instead of invalid', () => {
    expect(checkPortInput('')).toEqual({ kind: 'empty' })
    expect(checkPortInput('   ')).toEqual({ kind: 'empty' })
  })

  it('accepts the whole 1–65535 range', () => {
    expect(checkPortInput('1')).toEqual({ kind: 'valid', port: 1 })
    expect(checkPortInput('3000')).toEqual({ kind: 'valid', port: 3000 })
    expect(checkPortInput('65535')).toEqual({ kind: 'valid', port: 65535 })
    expect(checkPortInput(' 8080 ')).toEqual({ kind: 'valid', port: 8080 })
    expect(checkPortInput('03000')).toEqual({ kind: 'valid', port: 3000 })
  })

  it('rejects out-of-range numbers with a range message', () => {
    expect(checkPortInput('0')).toEqual({
      kind: 'invalid',
      message: '端口号需在 1–65535 之间',
    })
    expect(checkPortInput('65536')).toEqual({
      kind: 'invalid',
      message: '端口号需在 1–65535 之间',
    })
    expect(checkPortInput('9'.repeat(400))).toEqual({
      kind: 'invalid',
      message: '端口号需在 1–65535 之间',
    })
  })

  it('rejects anything that is not a plain integer', () => {
    const message = '端口号必须是 1–65535 之间的整数'
    expect(checkPortInput('abc')).toEqual({ kind: 'invalid', message })
    expect(checkPortInput('3000a')).toEqual({ kind: 'invalid', message })
    expect(checkPortInput('30.5')).toEqual({ kind: 'invalid', message })
    expect(checkPortInput('-1')).toEqual({ kind: 'invalid', message })
    expect(checkPortInput('1e3')).toEqual({ kind: 'invalid', message })
    expect(checkPortInput('3000 3001')).toEqual({ kind: 'invalid', message })
  })
})

describe('recent ports', () => {
  it('keeps the newest port first and de-duplicates', () => {
    expect(pushRecentPort([3000, 8080], 3000)).toEqual([3000, 8080])
    expect(pushRecentPort([3000, 8080], 5173)).toEqual([5173, 3000, 8080])
    expect(pushRecentPort([3000, 8080, 5173], 8080)).toEqual([8080, 3000, 5173])
  })

  it('never grows beyond five entries', () => {
    const next = pushRecentPort([1, 2, 3, 4, 5], 6)
    expect(next).toEqual([6, 1, 2, 3, 4])
    expect(next).toHaveLength(RECENT_PORTS_LIMIT)
  })

  it('drops invalid persisted values', () => {
    expect(normalizeRecentPorts([3000, 'x', 0, 70000, 3000, 8080])).toEqual([3000, 8080])
    expect(normalizeRecentPorts('nope')).toEqual([])
    expect(normalizeRecentPorts(undefined)).toEqual([])
    expect(pushRecentPort([3000], 0)).toEqual([3000])
  })

  it('compares lists by order', () => {
    expect(isSamePortList([1, 2], [1, 2])).toBe(true)
    expect(isSamePortList([1, 2], [2, 1])).toBe(false)
    expect(isSamePortList([], [])).toBe(true)
  })
})

describe('summarizeConnections', () => {
  it('reports protocols and states in a stable order', () => {
    const summary = summarizeConnections([
      connection({ protocol: 'UDP', state: 'OTHER' }),
      connection({ protocol: 'TCP', state: 'ESTABLISHED', remoteAddress: '127.0.0.1:5000' }),
      connection({ protocol: 'TCP', state: 'LISTEN' }),
    ])
    expect(summary.count).toBe(3)
    expect(summary.protocols).toEqual(['TCP', 'UDP'])
    expect(summary.states).toEqual(['LISTEN', 'ESTABLISHED', 'OTHER'])
    expect(summary.label).toBe('TCP / UDP · LISTEN、ESTABLISHED、OTHER')
  })

  it('de-duplicates repeated protocols and states', () => {
    const summary = summarizeConnections([
      connection(),
      connection({ localAddress: '127.0.0.1:3000' }),
    ])
    expect(summary.protocols).toEqual(['TCP'])
    expect(summary.states).toEqual(['LISTEN'])
    expect(summary.label).toBe('TCP · LISTEN')
  })

  it('returns an empty summary for no connections', () => {
    const summary = summarizeConnections([])
    expect(summary).toEqual({ count: 0, protocols: [], states: [], label: '' })
  })
})

describe('formatConnectionAddresses', () => {
  it('joins local and remote endpoints with an arrow', () => {
    expect(
      formatConnectionAddresses(
        connection({ state: 'ESTABLISHED', remoteAddress: '10.0.0.8:54321' }),
      ),
    ).toBe('0.0.0.0:3000 → 10.0.0.8:54321')
  })

  it('shows only the local endpoint when there is no remote one', () => {
    expect(formatConnectionAddresses(connection())).toBe('0.0.0.0:3000')
    expect(formatConnectionAddresses(connection({ remoteAddress: '  ' }))).toBe('0.0.0.0:3000')
  })
})

describe('toKillFeedback', () => {
  it('maps terminated to a success state', () => {
    expect(toKillFeedback(outcome({ message: '进程已退出' }))).toEqual({
      pid: 100,
      name: 'node.exe',
      kind: 'terminated',
      message: '进程已退出',
      canForce: false,
    })
  })

  it('maps still-running to a state that offers force kill', () => {
    const feedback = toKillFeedback(outcome({ status: 'still-running' }))
    expect(feedback.kind).toBe('still-running')
    expect(feedback.canForce).toBe(true)
    expect(feedback.message).toBe('进程仍在运行，可选择"强制结束"')
  })

  it('maps a denied failure to the elevation state', () => {
    const feedback = toKillFeedback(
      outcome({ status: 'failed', needsElevation: true, message: '拒绝访问，需要管理员权限' }),
    )
    expect(feedback.kind).toBe('needs-elevation')
    expect(feedback.canForce).toBe(false)
    expect(feedback.message).toBe('拒绝访问，需要管理员权限')
  })

  it('maps other failures and blocked outcomes', () => {
    expect(toKillFeedback(outcome({ status: 'failed' })).kind).toBe('failed')
    expect(toKillFeedback(outcome({ status: 'failed' })).message).toBe('结束进程失败')
    const blocked = toKillFeedback(outcome({ status: 'blocked', message: '系统进程受保护' }))
    expect(blocked.kind).toBe('blocked')
    expect(blocked.canForce).toBe(false)
    expect(blocked.message).toBe('系统进程受保护')
  })

  it('falls back to a default message when the service omits one', () => {
    expect(toKillFeedback(outcome({ message: '   ' })).message).toBe('进程已退出')
    expect(toKillFeedbackList([outcome(), outcome({ pid: 200, status: 'blocked' })])).toHaveLength(2)
  })
})

describe('banner and hint rules', () => {
  it('shows the elevation banner only for denied outcomes', () => {
    expect(needsElevationBanner(toKillFeedbackList([outcome()]))).toBe(false)
    expect(
      needsElevationBanner(
        toKillFeedbackList([outcome({ status: 'failed', needsElevation: true })]),
      ),
    ).toBe(true)
  })

  it('hints about guardian processes only when a kill happened and the port is still taken', () => {
    expect(needsGuardianHint([outcome()], [])).toBe(false)
    expect(needsGuardianHint([], [processInfo()])).toBe(false)
    expect(needsGuardianHint([outcome()], [processInfo()])).toBe(true)
  })
})

describe('target selection', () => {
  it('excludes protected processes from kill targets', () => {
    const processes = [
      processInfo({ pid: 4, name: 'System', blocked: true, blockedReason: '受保护' }),
      processInfo({ pid: 200 }),
    ]
    expect(killableProcesses(processes).map((item) => item.pid)).toEqual([200])
  })

  it('requires the extra confirmation when a target lives in a system directory', () => {
    expect(requiresSystemDirConfirm([processInfo()])).toBe(false)
    expect(requiresSystemDirConfirm([processInfo({ systemDir: true })])).toBe(true)
  })

  it('labels the current privilege level', () => {
    expect(formatElevationLabel(true)).toBe('管理员')
    expect(formatElevationLabel(false)).toBe('普通权限')
    expect(formatElevationLabel(null)).toBe('未知')
  })
})

describe('resolveElevation', () => {
  const appInfo: AppInfo = {
    platform: 'win32',
    appVersion: '0.1.0',
    elevated: false,
    canRelaunchAsAdmin: true,
  }

  it('falls back to AppInfo before the first scan', () => {
    expect(resolveElevation(null, appInfo)).toEqual({
      platform: 'win32',
      elevated: false,
      canRelaunchAsAdmin: true,
    })
    expect(resolveElevation(undefined, appInfo)).toEqual({
      platform: 'win32',
      elevated: false,
      canRelaunchAsAdmin: true,
    })
  })

  it('refreshes from the scan result once a scan exists', () => {
    const scanned = { platform: 'darwin' as const, elevated: true, canRelaunchAsAdmin: false }
    expect(resolveElevation(scanned, appInfo)).toEqual(scanned)
  })

  it('returns null when nothing is known yet', () => {
    expect(resolveElevation(null, null)).toBeNull()
  })
})
