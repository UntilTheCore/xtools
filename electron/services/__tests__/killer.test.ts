import { describe, expect, it } from 'vitest'
import {
  decodeCommandOutput,
  isBlockedProcess,
  isSystemDirPath,
  killProcess,
  type KillOptions,
  type RunCommand,
} from '../killer'

function ok(stdout = ''): { code: number; stdout: string; stderr: string } {
  return { code: 0, stdout, stderr: '' }
}

function epermError(): NodeJS.ErrnoException {
  const error: NodeJS.ErrnoException = new Error('kill EPERM')
  error.code = 'EPERM'
  return error
}

describe('isBlockedProcess', () => {
  it('blocks Windows system processes', () => {
    expect(isBlockedProcess({ pid: 4, name: 'System', platform: 'win32' }).blocked).toBe(true)
    expect(isBlockedProcess({ pid: 640, name: 'csrss.exe', platform: 'win32' }).blocked).toBe(true)
    expect(isBlockedProcess({ pid: 700, name: 'CSRSS.EXE', platform: 'win32' }).blocked).toBe(true)
    expect(isBlockedProcess({ pid: 800, name: 'wininit.exe', platform: 'win32' }).blocked).toBe(true)
    expect(isBlockedProcess({ pid: 900, name: 'services.exe', platform: 'win32' }).blocked).toBe(true)
    expect(isBlockedProcess({ pid: 4242, name: 'node.exe', platform: 'win32' })).toEqual({
      blocked: false,
    })
  })

  it('blocks macOS system processes', () => {
    expect(isBlockedProcess({ pid: 1, name: 'launchd', platform: 'darwin' }).blocked).toBe(true)
    expect(isBlockedProcess({ pid: 0, name: 'kernel_task', platform: 'darwin' }).blocked).toBe(true)
    expect(isBlockedProcess({ pid: 120, name: 'WindowServer', platform: 'darwin' }).blocked).toBe(
      true,
    )
    expect(isBlockedProcess({ pid: 120, name: 'windowserver', platform: 'darwin' }).blocked).toBe(
      true,
    )
    expect(isBlockedProcess({ pid: 4242, name: 'node', platform: 'darwin' })).toEqual({
      blocked: false,
    })
  })

  it("blocks the app's own pid and explains why", () => {
    const result = isBlockedProcess({ pid: 999, name: 'xtools.exe', platform: 'win32', selfPid: 999 })

    expect(result.blocked).toBe(true)
    expect(result.reason).toContain('自身')
    expect(isBlockedProcess({ pid: 998, name: 'node.exe', platform: 'win32', selfPid: 999 }).blocked).toBe(
      false,
    )
  })
})

describe('isSystemDirPath', () => {
  it('detects Windows system directories', () => {
    expect(isSystemDirPath('C:\\Windows\\System32\\svchost.exe', 'win32')).toBe(true)
    expect(isSystemDirPath('c:/windows/explorer.exe', 'win32')).toBe(true)
    expect(isSystemDirPath('C:\\Program Files\\nodejs\\node.exe', 'win32')).toBe(true)
    expect(isSystemDirPath('C:\\Program Files (x86)\\app\\a.exe', 'win32')).toBe(true)
    expect(isSystemDirPath('C:\\ProgramData\\svc\\svc.exe', 'win32')).toBe(true)
    expect(isSystemDirPath('D:\\work\\app\\node.exe', 'win32')).toBe(false)
    expect(isSystemDirPath('C:\\Windows.old\\setup.exe', 'win32')).toBe(false)
    expect(isSystemDirPath(undefined, 'win32')).toBe(false)
  })

  it('detects macOS system directories', () => {
    expect(
      isSystemDirPath('/System/Library/CoreServices/Finder.app/Contents/MacOS/Finder', 'darwin'),
    ).toBe(true)
    expect(isSystemDirPath('/usr/bin/ssh', 'darwin')).toBe(true)
    expect(isSystemDirPath('/Library/LaunchDaemons/com.example.plist', 'darwin')).toBe(true)
    expect(isSystemDirPath('/Applications/Safari.app/Contents/MacOS/Safari', 'darwin')).toBe(true)
    expect(isSystemDirPath('/Users/alice/app/node', 'darwin')).toBe(false)
    expect(isSystemDirPath('/usr', 'darwin')).toBe(true)
    expect(isSystemDirPath(undefined, 'darwin')).toBe(false)
  })
})

describe('decodeCommandOutput', () => {
  it('decodes UTF-8 output as-is', () => {
    expect(decodeCommandOutput([Buffer.from('成功: 已发送终止信号。', 'utf8')])).toBe(
      '成功: 已发送终止信号。',
    )
  })

  it('falls back to the Windows code page for non-UTF-8 output', () => {
    // 中文 Windows 上 taskkill 输出 GBK：190,220,190,248,183,195,206,202 = 拒绝访问
    const gbk = Buffer.from([190, 220, 190, 248, 183, 195, 206, 202])

    expect(decodeCommandOutput([gbk])).toBe('拒绝访问')
  })
})

describe('killProcess', () => {
  it('terminates gently with taskkill /PID only (no /F, no /T)', async () => {
    const calls: Array<{ cmd: string; args: string[] }> = []

    const outcome = await killProcess(4242, 'node.exe', {
      platform: 'win32',
      selfPid: 1,
      gracefulWaitMs: 0,
      run: async (cmd, args) => {
        calls.push({ cmd, args })
        return ok('成功: 已发送终止信号。')
      },
      isAlive: async () => false,
    })

    expect(outcome).toEqual({
      pid: 4242,
      name: 'node.exe',
      status: 'terminated',
      needsElevation: false,
      message: '进程已退出',
    })
    expect(calls).toEqual([{ cmd: 'taskkill', args: ['/PID', '4242'] }])
  })

  it('reports still-running after the graceful wait, then terminates with force', async () => {
    const calls: string[][] = []
    let alive = true
    const options: KillOptions = {
      platform: 'win32',
      selfPid: 1,
      gracefulWaitMs: 0,
      run: async (_cmd, args) => {
        calls.push(args)
        if (args.includes('/F')) alive = false
        return ok()
      },
      isAlive: async () => alive,
    }

    const gentle = await killProcess(4242, 'node.exe', options)
    expect(gentle.status).toBe('still-running')
    expect(gentle.message).toContain('强制结束')

    const forced = await killProcess(4242, 'node.exe', { ...options, force: true })
    expect(forced.status).toBe('terminated')
    expect(calls).toEqual([['/PID', '4242'], ['/F', '/PID', '4242']])
  })

  it('fails with needsElevation when taskkill reports access denied', async () => {
    const outcome = await killProcess(4242, 'node.exe', {
      platform: 'win32',
      selfPid: 1,
      gracefulWaitMs: 0,
      run: async () => ({
        code: 128,
        stdout: '',
        stderr: '错误: 无法终止进程 "PID 4242"。\n原因: 拒绝访问。',
      }),
      isAlive: async () => true,
    })

    expect(outcome.status).toBe('failed')
    expect(outcome.needsElevation).toBe(true)
    expect(outcome.message).toContain('拒绝访问')
  })

  it('detects the English access-denied message', async () => {
    const outcome = await killProcess(4242, 'node.exe', {
      platform: 'win32',
      selfPid: 1,
      gracefulWaitMs: 0,
      run: async () => ({
        code: 1,
        stdout: '',
        stderr:
          'ERROR: The process with PID 4242 could not be terminated.\nReason: Access is denied.',
      }),
      isAlive: async () => true,
    })

    expect(outcome.status).toBe('failed')
    expect(outcome.needsElevation).toBe(true)
  })

  it('never runs a command for blocked processes', async () => {
    let called = false
    const run: RunCommand = async () => {
      called = true
      return ok()
    }

    const system = await killProcess(4, 'System', {
      platform: 'win32',
      selfPid: 1,
      run,
      isAlive: async () => true,
    })
    const self = await killProcess(999, 'xtools.exe', {
      platform: 'win32',
      selfPid: 999,
      run,
      isAlive: async () => true,
    })
    const launchd = await killProcess(1, 'launchd', {
      platform: 'darwin',
      selfPid: 999,
      run,
      sendSignal: () => {
        called = true
      },
      isAlive: async () => true,
    })

    expect(system.status).toBe('blocked')
    expect(system.needsElevation).toBe(false)
    expect(self.status).toBe('blocked')
    expect(launchd.status).toBe('blocked')
    expect(called).toBe(false)
  })

  it('calls privilegedKill exactly once when a macOS gentle kill hits EPERM', async () => {
    const signals: Array<{ pid: number; signal: string }> = []
    const privileged: Array<{ pid: number; signal: string }> = []

    const outcome = await killProcess(4242, 'node', {
      platform: 'darwin',
      selfPid: 1,
      gracefulWaitMs: 0,
      sendSignal: (pid, signal) => {
        signals.push({ pid, signal })
        throw epermError()
      },
      isAlive: async () => false,
      privilegedKill: async (pid, signal) => {
        privileged.push({ pid, signal })
        return ok()
      },
    })

    expect(signals).toEqual([{ pid: 4242, signal: 'SIGTERM' }])
    expect(privileged).toEqual([{ pid: 4242, signal: 'TERM' }])
    expect(outcome.status).toBe('terminated')
  })

  it('reports macOS EPERM as failed when no privilegedKill is available', async () => {
    const outcome = await killProcess(4242, 'node', {
      platform: 'darwin',
      selfPid: 1,
      gracefulWaitMs: 0,
      sendSignal: () => {
        throw epermError()
      },
      isAlive: async () => true,
    })

    expect(outcome.status).toBe('failed')
    expect(outcome.needsElevation).toBe(true)
  })

  it('uses SIGKILL on macOS when force is requested', async () => {
    const signals: string[] = []

    const outcome = await killProcess(4242, 'node', {
      platform: 'darwin',
      selfPid: 1,
      force: true,
      gracefulWaitMs: 0,
      sendSignal: (_pid, signal) => {
        signals.push(signal)
      },
      isAlive: async () => false,
    })

    expect(signals).toEqual(['SIGKILL'])
    expect(outcome.status).toBe('terminated')
  })

  it('fails when a forced kill leaves the process running', async () => {
    const outcome = await killProcess(4242, 'node.exe', {
      platform: 'win32',
      selfPid: 1,
      force: true,
      gracefulWaitMs: 0,
      run: async () => ok(),
      isAlive: async () => true,
    })

    expect(outcome.status).toBe('failed')
    expect(outcome.needsElevation).toBe(false)
  })

  it('never throws when the command runner rejects', async () => {
    const outcome = await killProcess(4242, 'node.exe', {
      platform: 'win32',
      selfPid: 1,
      gracefulWaitMs: 0,
      run: async () => {
        throw new Error('spawn taskkill ENOENT')
      },
      isAlive: async () => true,
    })

    expect(outcome.status).toBe('still-running')
    expect(outcome.message).toContain('spawn taskkill ENOENT')
  })
})
