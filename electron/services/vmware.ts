/**
 * VMware Workstation 控制（仅 Windows）：定位 vmrun、枚举运行中的虚拟机、挂起全部虚拟机。
 * 纯 Node 实现，可注入命令执行器与路径检查，便于单元测试。
 */
import { spawn } from 'node:child_process'
import { existsSync as defaultExists } from 'node:fs'
import { join } from 'node:path'
import { decodeCommandOutput } from './portScanner'

const REG_TIMEOUT_MS = 3_000
const DEFAULT_LIST_TIMEOUT_MS = 10_000
/** 优雅关机动作总超时 */
export const DEFAULT_GRACEFUL_TIMEOUT_MS = 60_000

const REGISTRY_KEYS = [
  'HKLM\\SOFTWARE\\WOW6432Node\\VMware, Inc.\\VMware Workstation',
  'HKLM\\SOFTWARE\\VMware, Inc.\\VMware Workstation',
] as const

export interface ProcessResult {
  code: number | null
  stdout: string
  stderr: string
  timedOut?: boolean
}

export type RunProcess = (cmd: string, args: string[], timeoutMs: number) => Promise<ProcessResult>

export interface VmrunOptions {
  /** 命令执行器；测试可注入 */
  run?: RunProcess
  timeoutMs?: number
  /** 时间源；测试可注入 */
  now?: () => number
}

export interface VmwareInstallation {
  vmrunPath: string
  /** 用于提取程序图标的可执行文件；未找到 vmware.exe 时为 null */
  iconPath: string | null
}

export interface DetectVmwareOptions {
  platform?: NodeJS.Platform
  run?: RunProcess
  exists?: (path: string) => boolean
  env?: NodeJS.ProcessEnv
}

/** 执行外部命令并收集输出；超时后终止子进程 */
export function runProcess(cmd: string, args: string[], timeoutMs: number): Promise<ProcessResult> {
  return new Promise((resolve) => {
    const stdout: Buffer[] = []
    const stderr: Buffer[] = []
    let settled = false
    let timer: ReturnType<typeof setTimeout> | undefined

    const finish = (result: ProcessResult): void => {
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      resolve(result)
    }

    let child: ReturnType<typeof spawn>
    try {
      child = spawn(cmd, args, { windowsHide: true })
    } catch (error) {
      finish({ code: null, stdout: '', stderr: error instanceof Error ? error.message : String(error) })
      return
    }

    child.stdout?.on('data', (chunk: Buffer) => stdout.push(chunk))
    child.stderr?.on('data', (chunk: Buffer) => stderr.push(chunk))
    child.on('error', (error) => {
      finish({ code: null, stdout: '', stderr: error.message })
    })
    timer = setTimeout(() => {
      child.kill()
      finish({
        code: null,
        stdout: decodeCommandOutput(stdout),
        stderr: '执行超时',
        timedOut: true,
      })
    }, Math.max(1, timeoutMs))
    child.on('close', (code) => {
      finish({
        code,
        stdout: decodeCommandOutput(stdout),
        stderr: decodeCommandOutput(stderr),
      })
    })
  })
}

/** 解析 `vmrun list` 输出；格式不符合预期时返回 null */
export function parseVmrunListOutput(output: string): { total: number; vms: string[] } | null {
  const lines = output
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((line) => line.trim())
  const headerIndex = lines.findIndex((line) => /^Total running VMs:\s*\d+/i.test(line))
  if (headerIndex === -1) return null
  const matched = /^Total running VMs:\s*(\d+)/i.exec(lines[headerIndex] ?? '')
  const total = Number(matched?.[1])
  if (!Number.isFinite(total)) return null
  return { total, vms: lines.slice(headerIndex + 1).filter((line) => line.length > 0) }
}

function parseRegistryInstallPath(output: string): string | null {
  const match = /^\s*InstallPath\s+REG_SZ\s+(.+?)\s*$/im.exec(output)
  return match?.[1]?.trim() || null
}

function installationFromDir(
  dir: string,
  exists: (path: string) => boolean,
): VmwareInstallation | null {
  const vmrunPath = join(dir, 'vmrun.exe')
  if (!exists(vmrunPath)) return null
  const appPath = join(dir, 'vmware.exe')
  return { vmrunPath, iconPath: exists(appPath) ? appPath : null }
}

/** 在 Windows 上探测 VMware Workstation：先读注册表 InstallPath，再查常见安装目录 */
export async function detectVmware(options: DetectVmwareOptions = {}): Promise<VmwareInstallation | null> {
  const platform = options.platform ?? process.platform
  if (platform !== 'win32') return null
  const run = options.run ?? runProcess
  const exists = options.exists ?? defaultExists
  const env = options.env ?? process.env

  for (const key of REGISTRY_KEYS) {
    let result: ProcessResult
    try {
      result = await run('reg', ['query', key, '/v', 'InstallPath'], REG_TIMEOUT_MS)
    } catch {
      continue
    }
    if (result.code !== 0) continue
    const installPath = parseRegistryInstallPath(result.stdout)
    if (!installPath) continue
    const installation = installationFromDir(installPath, exists)
    if (installation) return installation
  }

  const roots = [
    env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)',
    env['ProgramFiles'] ?? 'C:\\Program Files',
  ]
  for (const root of roots) {
    const installation = installationFromDir(join(root, 'VMware', 'VMware Workstation'), exists)
    if (installation) return installation
  }
  return null
}

function commandFailure(result: ProcessResult): string {
  const detail = (result.stderr || result.stdout).trim()
  if (result.timedOut) return detail || '执行超时'
  if (detail) return detail
  return result.code === null ? '无法执行命令' : `退出码 ${result.code}`
}

export interface ListRunningVmsResult {
  ok: boolean
  timedOut: boolean
  vms: string[]
  error?: string
}

/** 枚举当前运行中的虚拟机路径 */
export async function listRunningVms(
  vmrunPath: string,
  options: VmrunOptions = {},
): Promise<ListRunningVmsResult> {
  const run = options.run ?? runProcess
  const timeoutMs = Math.max(1, options.timeoutMs ?? DEFAULT_LIST_TIMEOUT_MS)
  let result: ProcessResult
  try {
    result = await run(vmrunPath, ['list'], timeoutMs)
  } catch (error) {
    return {
      ok: false,
      timedOut: false,
      vms: [],
      error: error instanceof Error ? error.message : String(error),
    }
  }
  if (result.timedOut || result.code !== 0) {
    return {
      ok: false,
      timedOut: result.timedOut === true,
      vms: [],
      error: commandFailure(result),
    }
  }
  const parsed = parseVmrunListOutput(result.stdout)
  if (!parsed) return { ok: false, timedOut: false, vms: [], error: '无法解析 vmrun list 输出' }
  return { ok: true, timedOut: false, vms: parsed.vms }
}

export interface VmwareSuspendFailure {
  vm: string
  error: string
}

export interface VmwareSuspendResult {
  ok: boolean
  suspended: string[]
  failed: VmwareSuspendFailure[]
  /** 挂起后复核仍处于运行中的虚拟机 */
  remaining: string[]
  timedOut: boolean
  error?: string
}

/**
 * 挂起所有正在运行的虚拟机：先 `vmrun list` 枚举，逐台 `suspend <vmx> hard`，
 * 最后再次 `vmrun list` 复核是否已无运行中的虚拟机。总耗时受 timeoutMs 限制。
 */
export async function suspendAllVirtualMachines(
  vmrunPath: string,
  options: VmrunOptions = {},
): Promise<VmwareSuspendResult> {
  const run = options.run ?? runProcess
  const now = options.now ?? Date.now
  const timeoutMs = Math.max(1, options.timeoutMs ?? DEFAULT_GRACEFUL_TIMEOUT_MS)
  const deadline = now() + timeoutMs
  const remainingMs = (): number => deadline - now()
  const suspended: string[] = []
  const failed: VmwareSuspendFailure[] = []
  let timedOut = false
  let error: string | undefined

  const invoke = async (args: string[], limit: number): Promise<ProcessResult> => {
    try {
      return await run(vmrunPath, args, Math.max(1, limit))
    } catch (cause) {
      return {
        code: null,
        stdout: '',
        stderr: cause instanceof Error ? cause.message : String(cause),
      }
    }
  }

  const first = await listRunningVms(vmrunPath, { run, timeoutMs: remainingMs() })
  if (!first.ok) {
    return { ok: false, suspended, failed, remaining: [], timedOut: first.timedOut, error: first.error }
  }
  if (first.vms.length === 0) {
    return { ok: true, suspended, failed, remaining: [], timedOut: false }
  }

  for (const vm of first.vms) {
    const remaining = remainingMs()
    if (remaining <= 0) {
      timedOut = true
      break
    }
    const result = await invoke(['suspend', vm, 'hard'], remaining)
    if (result.timedOut) {
      timedOut = true
      failed.push({ vm, error: commandFailure(result) })
      break
    }
    if (result.code !== 0) {
      failed.push({ vm, error: commandFailure(result) })
      continue
    }
    suspended.push(vm)
  }

  let remaining: string[] = []
  let verified = false
  if (remainingMs() > 0) {
    const verify = await listRunningVms(vmrunPath, { run, timeoutMs: remainingMs() })
    if (verify.ok) {
      remaining = verify.vms
      verified = true
    } else {
      timedOut = timedOut || verify.timedOut
      error = verify.error
    }
  } else {
    timedOut = true
  }

  const ok = verified && !timedOut && failed.length === 0 && remaining.length === 0
  return { ok, suspended, failed, remaining, timedOut, ...(error ? { error } : {}) }
}
