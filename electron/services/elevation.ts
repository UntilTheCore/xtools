import { app } from 'electron'
import { spawn } from 'node:child_process'

export interface ElevationState {
  platform: NodeJS.Platform
  elevated: boolean
  canRelaunchAsAdmin: boolean
}

interface RunResult {
  code: number
  stdout: string
  stderr: string
}

function run(command: string, args: string[]): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { windowsHide: true })
    let stdout = ''
    let stderr = ''
    child.stdout?.on('data', (chunk: Buffer) => {
      stdout += chunk.toString()
    })
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString()
    })
    child.on('error', reject)
    child.on('close', (code) => resolve({ code: code ?? 0, stdout, stderr }))
  })
}

async function isWindowsElevated(): Promise<boolean> {
  const { code } = await run('net', ['session'])
  return code === 0
}

export async function getElevationState(): Promise<ElevationState> {
  const platform = process.platform
  if (platform === 'win32') {
    return { platform, elevated: await isWindowsElevated(), canRelaunchAsAdmin: true }
  }
  if (platform === 'darwin') {
    return { platform, elevated: process.getuid?.() === 0, canRelaunchAsAdmin: false }
  }
  return { platform, elevated: false, canRelaunchAsAdmin: false }
}

export async function relaunchAsAdmin(): Promise<void> {
  if (process.platform !== 'win32') {
    throw new Error('当前平台不支持以管理员身份重启应用，请在操作时通过系统授权弹窗提权')
  }

  const quote = (value: string) => `'${value.replace(/'/g, "''")}'`
  const args = process.argv.slice(1)
  const argumentList = args.length > 0 ? ` -ArgumentList ${args.map(quote).join(',')}` : ''
  const script = `Start-Process -FilePath ${quote(process.execPath)}${argumentList} -Verb RunAs`

  const { code, stderr } = await run('powershell.exe', [
    '-NoProfile',
    '-NonInteractive',
    '-Command',
    script,
  ])
  if (code !== 0) {
    throw new Error(`以管理员身份重启失败（可能已取消授权）：${stderr.trim()}`)
  }
  app.exit(0)
}

export async function runPrivileged(
  command: string,
  args: string[],
): Promise<{ code: number; stdout: string; stderr: string }> {
  if (process.platform === 'darwin') {
    const shellQuote = (value: string) => `'${value.replace(/'/g, `'\\''`)}'`
    const appleScriptQuote = (value: string) =>
      `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
    const shellCommand = [command, ...args].map(shellQuote).join(' ')
    const script = `do shell script ${appleScriptQuote(shellCommand)} with administrator privileges`
    return run('osascript', ['-e', script])
  }

  if (process.platform === 'win32') {
    if (!(await isWindowsElevated())) {
      throw new Error('需要管理员权限，请先以管理员身份重启 xtools')
    }
    return run(command, args)
  }

  throw new Error('当前平台不支持提权执行命令')
}
