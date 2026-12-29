import { describe, expect, it } from 'vitest'
import {
  decodeCommandOutput,
  parseLsofOutput,
  parseWindowsConnections,
  parseWindowsProcesses,
  scanPort,
  type RunCommand,
} from '../portScanner'

const TCP_LISTEN_ROW = {
  LocalAddress: '0.0.0.0',
  LocalPort: 3000,
  RemoteAddress: '0.0.0.0',
  RemotePort: 0,
  State: 'Listen',
  OwningProcess: 1234,
}

const LSOF_OUTPUT = `COMMAND   PID USER   FD   TYPE DEVICE SIZE/OFF NODE NAME
node    12345 alice   20u  IPv4 0x1a2b3c4      0t0  TCP *:3000 (LISTEN)
node    12345 alice   21u  IPv4 0x1a2b3c5      0t0  TCP 127.0.0.1:3000->127.0.0.1:54321 (ESTABLISHED)
Chrome  67890 alice   30u  IPv4 0x1a2b3c6      0t0  UDP *:3000
`

describe('parseWindowsConnections', () => {
  it('parses the single-object shape returned for one row', () => {
    expect(parseWindowsConnections(JSON.stringify(TCP_LISTEN_ROW))).toEqual([
      { pid: 1234, protocol: 'TCP', state: 'LISTEN', localAddress: '0.0.0.0:3000' },
    ])
  })

  it('parses an array with Listen / Established / other states and UDP rows', () => {
    const json = JSON.stringify([
      TCP_LISTEN_ROW,
      {
        LocalAddress: '127.0.0.1',
        LocalPort: 3000,
        RemoteAddress: '127.0.0.1',
        RemotePort: 54321,
        State: 'Established',
        OwningProcess: 1234,
      },
      {
        LocalAddress: '::1',
        LocalPort: 3000,
        RemoteAddress: '::1',
        RemotePort: 54322,
        State: 'TimeWait',
        OwningProcess: 4321,
      },
      // Get-NetUDPEndpoint 没有 State / Remote* 列
      { LocalAddress: '0.0.0.0', LocalPort: 3000, OwningProcess: 999 },
    ])

    expect(parseWindowsConnections(json)).toEqual([
      { pid: 1234, protocol: 'TCP', state: 'LISTEN', localAddress: '0.0.0.0:3000' },
      {
        pid: 1234,
        protocol: 'TCP',
        state: 'ESTABLISHED',
        localAddress: '127.0.0.1:3000',
        remoteAddress: '127.0.0.1:54321',
      },
      {
        pid: 4321,
        protocol: 'TCP',
        state: 'OTHER',
        localAddress: '[::1]:3000',
        remoteAddress: '[::1]:54322',
      },
      { pid: 999, protocol: 'UDP', state: 'OTHER', localAddress: '0.0.0.0:3000' },
    ])
  })

  it('honours an explicit protocol argument', () => {
    const udp = JSON.stringify([{ LocalAddress: '0.0.0.0', LocalPort: 3000, OwningProcess: 999 }])

    expect(parseWindowsConnections(udp, 'UDP')).toEqual([
      { pid: 999, protocol: 'UDP', state: 'OTHER', localAddress: '0.0.0.0:3000' },
    ])
  })

  it('parses the numeric TcpState enum emitted by ConvertTo-Json', () => {
    // 真实输出：State 是 .NET TcpState 枚举数字（2 = Listen，5 = Established）
    const json =
      '[{"LocalAddress":"::1","LocalPort":57102,"RemoteAddress":"::","RemotePort":0,"State":2,"OwningProcess":33980},' +
      '{"LocalAddress":"127.0.0.1","LocalPort":57102,"RemoteAddress":"127.0.0.1","RemotePort":52000,"State":5,"OwningProcess":33980},' +
      '{"LocalAddress":"127.0.0.1","LocalPort":57102,"RemoteAddress":"127.0.0.1","RemotePort":52001,"State":11,"OwningProcess":33980}]'

    expect(parseWindowsConnections(json)).toEqual([
      { pid: 33980, protocol: 'TCP', state: 'LISTEN', localAddress: '[::1]:57102' },
      {
        pid: 33980,
        protocol: 'TCP',
        state: 'ESTABLISHED',
        localAddress: '127.0.0.1:57102',
        remoteAddress: '127.0.0.1:52000',
      },
      {
        pid: 33980,
        protocol: 'TCP',
        state: 'OTHER',
        localAddress: '127.0.0.1:57102',
        remoteAddress: '127.0.0.1:52001',
      },
    ])
  })

  it('returns an empty list for empty or malformed output', () => {
    expect(parseWindowsConnections('')).toEqual([])
    expect(parseWindowsConnections('   \n')).toEqual([])
    expect(parseWindowsConnections('ConvertTo-Json: 失败')).toEqual([])
    expect(parseWindowsConnections('[{"LocalPort":3000}]')).toEqual([])
  })
})

describe('parseWindowsProcesses', () => {
  it('marks rows without ExecutablePath as needing elevation', () => {
    const json = JSON.stringify([
      {
        ProcessId: 1234,
        Name: 'node.exe',
        ExecutablePath: 'C:\\Program Files\\nodejs\\node.exe',
      },
      { ProcessId: 4, Name: 'System', ExecutablePath: null },
    ])

    expect(parseWindowsProcesses(json)).toEqual([
      {
        pid: 1234,
        name: 'node.exe',
        exePath: 'C:\\Program Files\\nodejs\\node.exe',
        needsElevationForInfo: false,
      },
      { pid: 4, name: 'System', exePath: undefined, needsElevationForInfo: true },
    ])
  })

  it('falls back to 未知进程 when the name is missing', () => {
    const json = JSON.stringify({ ProcessId: 888, Name: '', ExecutablePath: 'D:\\a.exe' })

    expect(parseWindowsProcesses(json)).toEqual([
      { pid: 888, name: '未知进程', exePath: 'D:\\a.exe', needsElevationForInfo: true },
    ])
  })

  it('returns an empty list when nothing was found', () => {
    expect(parseWindowsProcesses('')).toEqual([])
  })
})

describe('parseLsofOutput', () => {
  it('parses LISTEN, ESTABLISHED and UDP rows', () => {
    expect(parseLsofOutput(LSOF_OUTPUT)).toEqual([
      { pid: 12345, protocol: 'TCP', state: 'LISTEN', localAddress: '*:3000' },
      {
        pid: 12345,
        protocol: 'TCP',
        state: 'ESTABLISHED',
        localAddress: '127.0.0.1:3000',
        remoteAddress: '127.0.0.1:54321',
      },
      { pid: 67890, protocol: 'UDP', state: 'OTHER', localAddress: '*:3000' },
    ])
  })

  it('handles command names containing spaces and IPv6 endpoints', () => {
    const text = `COMMAND   PID USER   FD   TYPE DEVICE SIZE/OFF NODE NAME
Google Chrome 777 alice   40u  IPv6 0x1a2b3c7      0t0  TCP [::1]:3000->[::1]:52000 (ESTABLISHED)
`

    expect(parseLsofOutput(text)).toEqual([
      {
        pid: 777,
        protocol: 'TCP',
        state: 'ESTABLISHED',
        localAddress: '[::1]:3000',
        remoteAddress: '[::1]:52000',
      },
    ])
  })

  it('ignores the header and non-table lines', () => {
    const text = `lsof: WARNING: can't stat() smbfs file systems
COMMAND   PID USER   FD   TYPE DEVICE SIZE/OFF NODE NAME
`

    expect(parseLsofOutput(text)).toEqual([])
    expect(parseLsofOutput('')).toEqual([])
  })
})

describe('decodeCommandOutput', () => {
  it('keeps UTF-8 output and falls back to the Windows code page', () => {
    expect(decodeCommandOutput([Buffer.from('node.exe', 'utf8')])).toBe('node.exe')
    // 中文 Windows 上 powershell 输出 GBK：190,220,190,248,183,195,206,202 = 拒绝访问
    expect(decodeCommandOutput([Buffer.from([190, 220, 190, 248, 183, 195, 206, 202])])).toBe(
      '拒绝访问',
    )
  })
})

describe('scanPort', () => {
  it('aggregates one process per unique pid on Windows and uses PowerShell only', async () => {
    const tcpJson = JSON.stringify([
      TCP_LISTEN_ROW,
      {
        LocalAddress: '127.0.0.1',
        LocalPort: 3000,
        RemoteAddress: '127.0.0.1',
        RemotePort: 54321,
        State: 'Established',
        OwningProcess: 1234,
      },
      { ...TCP_LISTEN_ROW, OwningProcess: 4321 },
    ])
    const calls: Array<{ cmd: string; args: string[] }> = []

    const run: RunCommand = async (cmd, args) => {
      calls.push({ cmd, args })
      const script = args[args.length - 1] ?? ''
      if (script.includes('Get-NetTCPConnection')) return { code: 0, stdout: tcpJson, stderr: '' }
      if (script.includes('Get-NetUDPEndpoint')) return { code: 0, stdout: '', stderr: '' }
      const pid = /ProcessId=(\d+)/.exec(script)?.[1]
      if (pid === '1234') {
        return {
          code: 0,
          stdout: JSON.stringify({
            ProcessId: 1234,
            Name: 'node.exe',
            ExecutablePath: 'D:\\work\\node.exe',
          }),
          stderr: '',
        }
      }
      return {
        code: 0,
        stdout: JSON.stringify({ ProcessId: 4321, Name: 'System', ExecutablePath: null }),
        stderr: '',
      }
    }

    const result = await scanPort(3000, { platform: 'win32', run })

    expect(result.connections).toHaveLength(3)
    expect(result.processes).toEqual([
      {
        pid: 1234,
        name: 'node.exe',
        exePath: 'D:\\work\\node.exe',
        needsElevationForInfo: false,
      },
      { pid: 4321, name: 'System', exePath: undefined, needsElevationForInfo: true },
    ])
    expect(result.warnings.some((warning) => warning.includes('4321'))).toBe(true)
    expect(calls.every((call) => call.cmd === 'powershell')).toBe(true)
    expect(calls[0]?.args.slice(0, 3)).toEqual(['-NoProfile', '-NonInteractive', '-Command'])
    expect(calls[0]?.args[3]).toContain('Get-NetTCPConnection -LocalPort 3000')
    expect(calls[1]?.args[3]).toContain('Get-NetUDPEndpoint -LocalPort 3000')
    expect(calls.some((call) => (call.args[3] ?? '').includes('Win32_Process'))).toBe(true)
  })

  it('reports an unreadable process as 未知进程 with a warning', async () => {
    const run: RunCommand = async (_cmd, args) => {
      const script = args[args.length - 1] ?? ''
      if (script.includes('Get-NetTCPConnection')) {
        return { code: 0, stdout: JSON.stringify(TCP_LISTEN_ROW), stderr: '' }
      }
      if (script.includes('Get-NetUDPEndpoint')) return { code: 0, stdout: '', stderr: '' }
      return { code: 1, stdout: '', stderr: '拒绝访问' }
    }

    const result = await scanPort(3000, { platform: 'win32', run })

    expect(result.processes).toEqual([
      { pid: 1234, name: '未知进程', exePath: undefined, needsElevationForInfo: true },
    ])
    expect(result.warnings.some((warning) => warning.includes('拒绝访问'))).toBe(true)
  })

  it('never throws when a command fails', async () => {
    const run: RunCommand = async () => {
      throw new Error('spawn powershell ENOENT')
    }

    const result = await scanPort(3000, { platform: 'win32', run })

    expect(result.connections).toEqual([])
    expect(result.processes).toEqual([])
    expect(result.warnings.length).toBeGreaterThan(0)
  })

  it('treats empty output with exit code 1 as a free port', async () => {
    // 端口空闲时 Get-Net* 找不到匹配行：输出为空、stderr 为空、退出码为 1
    const run: RunCommand = async () => ({ code: 1, stdout: '', stderr: '' })

    const result = await scanPort(3000, { platform: 'win32', run })

    expect(result.connections).toEqual([])
    expect(result.processes).toEqual([])
    expect(result.warnings).toEqual([])
  })

  it('resolves process paths via ps on macOS', async () => {
    const calls: Array<{ cmd: string; args: string[] }> = []
    const run: RunCommand = async (cmd, args) => {
      calls.push({ cmd, args })
      if (cmd === 'lsof') return { code: 0, stdout: LSOF_OUTPUT, stderr: '' }
      if (cmd === 'ps') return { code: 0, stdout: '/usr/local/bin/node\n', stderr: '' }
      return { code: 1, stdout: '', stderr: 'unexpected command' }
    }

    const result = await scanPort(3000, { platform: 'darwin', run })

    expect(calls[0]).toEqual({ cmd: 'lsof', args: ['-nP', '-i', ':3000'] })
    expect(calls[1]).toEqual({ cmd: 'ps', args: ['-p', '12345', '-o', 'comm='] })
    expect(result.processes[0]).toEqual({
      pid: 12345,
      name: 'node',
      exePath: '/usr/local/bin/node',
      needsElevationForInfo: false,
    })
    expect(result.processes.map((info) => info.pid)).toEqual([12345, 67890])
  })

  it('warns on macOS when nothing is found and the app is not root', async () => {
    const run: RunCommand = async () => ({ code: 1, stdout: '', stderr: '' })
    const isRoot = process.getuid?.() === 0

    const result = await scanPort(3000, { platform: 'darwin', run })

    expect(result.connections).toEqual([])
    expect(result.warnings.some((warning) => warning.includes('其他用户'))).toBe(!isRoot)
  })
})
