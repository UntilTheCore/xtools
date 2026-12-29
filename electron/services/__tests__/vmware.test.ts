import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  detectVmware,
  parseVmrunListOutput,
  suspendAllVirtualMachines,
  type RunProcess,
} from '../vmware'

const REG_OUTPUT = [
  '',
  'HKEY_LOCAL_MACHINE\\SOFTWARE\\WOW6432Node\\VMware, Inc.\\VMware Workstation',
  '    InstallPath    REG_SZ    D:\\softInstall\\vmware\\',
  '',
].join('\r\n')

describe('parseVmrunListOutput', () => {
  it('解析总数与含空格 / 中文的虚拟机路径', () => {
    const output = 'Total running VMs: 2\r\nC:\\vm\\Debian 12.x 64 位.vmx\r\nD:\\vm\\win 11.vmx\r\n'

    expect(parseVmrunListOutput(output)).toEqual({
      total: 2,
      vms: ['C:\\vm\\Debian 12.x 64 位.vmx', 'D:\\vm\\win 11.vmx'],
    })
  })

  it('支持 0 台虚拟机', () => {
    expect(parseVmrunListOutput('Total running VMs: 0\r\n')).toEqual({ total: 0, vms: [] })
  })

  it('输出格式不符合预期时返回 null', () => {
    expect(parseVmrunListOutput('')).toBeNull()
    expect(parseVmrunListOutput('vmrun: command failed')).toBeNull()
  })
})

describe('detectVmware', () => {
  it('优先使用注册表 InstallPath 并定位 vmrun 与 vmware.exe', async () => {
    const calls: Array<{ cmd: string; args: string[] }> = []
    const run: RunProcess = async (cmd, args) => {
      calls.push({ cmd, args })
      return { code: 0, stdout: REG_OUTPUT, stderr: '' }
    }
    const installDir = join('D:\\softInstall', 'vmware')
    const existing = new Set([join(installDir, 'vmrun.exe'), join(installDir, 'vmware.exe')])

    const result = await detectVmware({
      platform: 'win32',
      run,
      exists: (path) => existing.has(path),
      env: {},
    })

    expect(calls[0]?.cmd).toBe('reg')
    expect(calls[0]?.args).toEqual([
      'query',
      'HKLM\\SOFTWARE\\WOW6432Node\\VMware, Inc.\\VMware Workstation',
      '/v',
      'InstallPath',
    ])
    expect(result).toEqual({
      vmrunPath: join(installDir, 'vmrun.exe'),
      iconPath: join(installDir, 'vmware.exe'),
    })
  })

  it('注册表不可用时回退常见安装目录', async () => {
    const run: RunProcess = async () => ({ code: 1, stdout: '', stderr: 'not found' })
    const vmrunPath = join(
      'C:\\Program Files (x86)',
      'VMware',
      'VMware Workstation',
      'vmrun.exe',
    )

    const result = await detectVmware({
      platform: 'win32',
      run,
      exists: (path) => path === vmrunPath,
      env: { 'ProgramFiles(x86)': 'C:\\Program Files (x86)' },
    })

    expect(result).toEqual({ vmrunPath, iconPath: null })
  })

  it('非 Windows 平台返回 null', async () => {
    expect(await detectVmware({ platform: 'darwin' })).toBeNull()
  })
})

describe('suspendAllVirtualMachines', () => {
  it('逐台 hard 挂起并复核到 0 台', async () => {
    const calls: string[][] = []
    let listCalls = 0
    const run: RunProcess = async (_cmd, args) => {
      calls.push(args)
      if (args[0] === 'list') {
        listCalls += 1
        return {
          code: 0,
          stdout:
            listCalls === 1
              ? 'Total running VMs: 2\r\nC:\\vm\\a.vmx\r\nC:\\vm\\b.vmx\r\n'
              : 'Total running VMs: 0\r\n',
          stderr: '',
        }
      }
      return { code: 0, stdout: '', stderr: '' }
    }

    const result = await suspendAllVirtualMachines('vmrun.exe', { run, timeoutMs: 60_000 })

    expect(result).toEqual({
      ok: true,
      suspended: ['C:\\vm\\a.vmx', 'C:\\vm\\b.vmx'],
      failed: [],
      remaining: [],
      timedOut: false,
    })
    expect(calls).toEqual([
      ['list'],
      ['suspend', 'C:\\vm\\a.vmx', 'hard'],
      ['suspend', 'C:\\vm\\b.vmx', 'hard'],
      ['list'],
    ])
  })

  it('没有运行中的虚拟机时直接成功', async () => {
    const calls: string[][] = []
    const run: RunProcess = async (_cmd, args) => {
      calls.push(args)
      return { code: 0, stdout: 'Total running VMs: 0\r\n', stderr: '' }
    }

    const result = await suspendAllVirtualMachines('vmrun.exe', { run })

    expect(result.ok).toBe(true)
    expect(result.suspended).toEqual([])
    expect(calls).toEqual([['list']])
  })

  it('单台失败不阻塞其余虚拟机，复核仍有运行中时返回失败详情', async () => {
    let listCalls = 0
    const run: RunProcess = async (_cmd, args) => {
      if (args[0] === 'list') {
        listCalls += 1
        return {
          code: 0,
          stdout:
            listCalls === 1
              ? 'Total running VMs: 2\r\nC:\\vm\\a.vmx\r\nC:\\vm\\b.vmx\r\n'
              : 'Total running VMs: 1\r\nC:\\vm\\a.vmx\r\n',
          stderr: '',
        }
      }
      if (args[1] === 'C:\\vm\\a.vmx') return { code: 1, stdout: '', stderr: '该虚拟机被锁定' }
      return { code: 0, stdout: '', stderr: '' }
    }

    const result = await suspendAllVirtualMachines('vmrun.exe', { run, timeoutMs: 60_000 })

    expect(result).toEqual({
      ok: false,
      suspended: ['C:\\vm\\b.vmx'],
      failed: [{ vm: 'C:\\vm\\a.vmx', error: '该虚拟机被锁定' }],
      remaining: ['C:\\vm\\a.vmx'],
      timedOut: false,
    })
  })

  it('超时返回 timedOut 且不抛错', async () => {
    let now = 0
    const run: RunProcess = async (_cmd, args) => {
      if (args[0] === 'list') {
        return { code: 0, stdout: 'Total running VMs: 1\r\nC:\\vm\\a.vmx\r\n', stderr: '' }
      }
      now += 61_000
      return { code: null, stdout: '', stderr: '执行超时', timedOut: true }
    }

    const result = await suspendAllVirtualMachines('vmrun.exe', {
      run,
      timeoutMs: 60_000,
      now: () => now,
    })

    expect(result.ok).toBe(false)
    expect(result.timedOut).toBe(true)
    expect(result.failed).toHaveLength(1)
  })
})
