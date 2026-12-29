/**
 * 结束进程（纯 Node 实现，不依赖 electron，便于单元测试）。
 *
 * 策略：先温和终止（Windows `taskkill /PID`，macOS `SIGTERM`，都不带 `/T`，不结束子进程树），
 * 等待 `gracefulWaitMs`（默认 2000ms）后仍未退出则返回 `still-running`，由界面提供"强制结束"。
 * 系统进程黑名单与自身进程永远不会被结束。
 */
import { spawn } from 'node:child_process'

export interface CommandResult {
  code: number
  stdout: string
  stderr: string
}

export type RunCommand = (cmd: string, args: string[]) => Promise<CommandResult>

export interface KillOptions {
  platform: NodeJS.Platform
  /** 为 true 时跳过温和终止，直接强制结束 */
  force?: boolean
  /** 命令执行器；测试可注入 */
  run?: RunCommand
  /** 进程存活探测；测试可注入 */
  isAlive?: (pid: number) => Promise<boolean>
  /** macOS 提权结束（触发系统授权弹窗）；测试可注入 */
  privilegedKill?: (pid: number, signal: 'TERM' | 'KILL') => Promise<CommandResult>
  /** 温和终止后的等待时长（毫秒），默认 2000 */
  gracefulWaitMs?: number
  /** 应用自身 PID，默认 `process.pid` */
  selfPid?: number
  /** 发送信号；默认 `process.kill`，测试可注入 */
  sendSignal?: (pid: number, signal: 'SIGTERM' | 'SIGKILL') => void
}

export type KillStatus = 'terminated' | 'still-running' | 'failed' | 'blocked'

export interface KillOutcome {
  pid: number
  name: string
  status: KillStatus
  needsElevation: boolean
  message?: string
}

const DEFAULT_GRACEFUL_WAIT_MS = 2000
const POLL_INTERVAL_MS = 100

const WINDOWS_BLOCKED_NAMES = ['system', 'csrss.exe', 'wininit.exe', 'services.exe']
const DARWIN_BLOCKED_NAMES = ['launchd', 'kernel_task', 'windowserver']

const WINDOWS_SYSTEM_ROOTS = ['windows', 'program files', 'program files (x86)', 'programdata']
const DARWIN_SYSTEM_ROOTS = ['/system', '/usr', '/library', '/applications']

// ── 保护名单 ─────────────────────────────────────────────────────

export function isBlockedProcess(input: {
  pid: number
  name: string
  platform: NodeJS.Platform
  selfPid?: number
}): { blocked: boolean; reason?: string } {
  const { pid, platform } = input
  const name = input.name.trim().toLowerCase()

  if (input.selfPid !== undefined && pid === input.selfPid) {
    return { blocked: true, reason: '不能结束 xtools 自身进程' }
  }

  if (platform === 'win32') {
    if (pid === 4) return { blocked: true, reason: '系统进程 System（PID 4）受保护，不能结束' }
    if (WINDOWS_BLOCKED_NAMES.includes(name)) {
      return { blocked: true, reason: `系统进程 ${input.name} 受保护，不能结束` }
    }
    return { blocked: false }
  }

  if (platform === 'darwin') {
    if (pid === 1) return { blocked: true, reason: '系统进程 launchd（PID 1）受保护，不能结束' }
    if (DARWIN_BLOCKED_NAMES.includes(name)) {
      return { blocked: true, reason: `系统进程 ${input.name} 受保护，不能结束` }
    }
    return { blocked: false }
  }

  return { blocked: false }
}

/** 可执行文件是否位于系统目录（结束前需要额外二次确认） */
export function isSystemDirPath(exePath: string | undefined, platform: NodeJS.Platform): boolean {
  if (!exePath) return false

  if (platform === 'win32') {
    const normalized = exePath
      .replace(/\//g, '\\')
      .replace(/^\\\\[?.]\\/, '')
      .toLowerCase()
    const withoutDrive = normalized.replace(/^[a-z]:/, '')
    return WINDOWS_SYSTEM_ROOTS.some(
      (root) => withoutDrive === `\\${root}` || withoutDrive.startsWith(`\\${root}\\`),
    )
  }

  if (platform === 'darwin') {
    const normalized = exePath.replace(/\\/g, '/').toLowerCase()
    return DARWIN_SYSTEM_ROOTS.some(
      (root) => normalized === root || normalized.startsWith(`${root}/`),
    )
  }

  return false
}

// ── 工具函数 ──────────────────────────────────────────────────────

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function isAccessDenied(text: string): boolean {
  const lower = text.toLowerCase()
  return (
    lower.includes('拒绝访问') ||
    lower.includes('access is denied') ||
    lower.includes('operation not permitted') ||
    lower.includes('permission denied') ||
    lower.includes('eperm')
  )
}

function isPermissionError(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException | null)?.code
  if (code === 'EPERM' || code === 'EACCES') return true
  return error instanceof Error && isAccessDenied(error.message)
}

function isMissingProcessError(error: unknown): boolean {
  return (error as NodeJS.ErrnoException | null)?.code === 'ESRCH'
}

function firstLine(text: string): string {
  return text.split(/\r?\n/).find((line) => line.trim().length > 0)?.trim() ?? ''
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}

const UTF8_DECODER = new TextDecoder('utf-8', { fatal: true })
let legacyDecoder: TextDecoder | null | undefined

/**
 * 解码命令输出。
 *
 * Windows 命令行工具（taskkill / powershell）按系统代码页输出，中文环境下是 GBK 而非 UTF-8；
 * 直接按 UTF-8 解码会得到乱码，导致"拒绝访问"无法被识别，因此先严格按 UTF-8 解码，失败再回退 GBK。
 */
export function decodeCommandOutput(chunks: Buffer[]): string {
  const buffer = Buffer.concat(chunks)
  try {
    return UTF8_DECODER.decode(buffer)
  } catch {
    if (legacyDecoder === undefined) {
      try {
        legacyDecoder = new TextDecoder('gbk')
      } catch {
        legacyDecoder = null
      }
    }
    return legacyDecoder ? legacyDecoder.decode(buffer) : buffer.toString('latin1')
  }
}

function normalizeWait(value: number | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? value
    : DEFAULT_GRACEFUL_WAIT_MS
}

async function exec(run: RunCommand, cmd: string, args: string[]): Promise<CommandResult> {
  try {
    return await run(cmd, args)
  } catch (error) {
    return { code: -1, stdout: '', stderr: errorText(error) }
  }
}

const defaultRun: RunCommand = (cmd, args) =>
  new Promise<CommandResult>((resolve) => {
    const stdout: Buffer[] = []
    const stderr: Buffer[] = []
    const child = spawn(cmd, args, { windowsHide: true })
    child.stdout?.on('data', (chunk: Buffer) => {
      stdout.push(chunk)
    })
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr.push(chunk)
    })
    child.on('error', (error) =>
      resolve({
        code: -1,
        stdout: decodeCommandOutput(stdout),
        stderr: `${decodeCommandOutput(stderr)}${errorText(error)}`,
      }),
    )
    child.on('close', (code) =>
      resolve({ code: code ?? 0, stdout: decodeCommandOutput(stdout), stderr: decodeCommandOutput(stderr) }),
    )
  })

function defaultSendSignal(pid: number, signal: 'SIGTERM' | 'SIGKILL'): void {
  process.kill(pid, signal)
}

async function defaultIsAlive(pid: number): Promise<boolean> {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    // EPERM 说明进程存在但当前用户无权发信号
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

/** 轮询直到进程退出；返回 true 表示已退出 */
async function waitForExit(
  isAlive: (pid: number) => Promise<boolean>,
  pid: number,
  waitMs: number,
): Promise<boolean> {
  const deadline = Date.now() + waitMs
  for (;;) {
    if (!(await isAlive(pid))) return true
    const remaining = deadline - Date.now()
    if (remaining <= 0) return false
    await delay(Math.min(POLL_INTERVAL_MS, remaining))
  }
}

// ── 终止 ─────────────────────────────────────────────────────────

interface TerminateAttempt {
  /** 权限不足（拒绝访问 / EPERM） */
  denied: boolean
  failure?: string
}

async function terminate(
  pid: number,
  mode: 'gentle' | 'force',
  options: KillOptions,
): Promise<TerminateAttempt> {
  if (options.platform === 'win32') {
    // 不带 /T：只结束目标进程，不结束子进程树
    const args = mode === 'force' ? ['/F', '/PID', String(pid)] : ['/PID', String(pid)]
    const result = await exec(options.run ?? defaultRun, 'taskkill', args)
    const output = `${result.stdout}\n${result.stderr}`.trim()
    if (isAccessDenied(output)) return { denied: true, failure: firstLine(output) }
    if (result.code !== 0) {
      return { denied: false, failure: firstLine(output) || `taskkill 退出码 ${result.code}` }
    }
    return { denied: false }
  }

  const send = options.sendSignal ?? defaultSendSignal
  try {
    send(pid, mode === 'force' ? 'SIGKILL' : 'SIGTERM')
    return { denied: false }
  } catch (error) {
    if (isMissingProcessError(error)) return { denied: false }
    if (isPermissionError(error)) return { denied: true, failure: errorText(error) }
    return { denied: false, failure: errorText(error) }
  }
}

function deniedOutcome(pid: number, name: string, attempt: TerminateAttempt): KillOutcome {
  return {
    pid,
    name,
    status: 'failed',
    needsElevation: true,
    message: attempt.failure
      ? `拒绝访问，需要管理员权限：${attempt.failure}`
      : '拒绝访问，需要管理员权限',
  }
}

/** macOS 提权结束（会触发系统授权弹窗），只调用一次 */
async function privilegedTerminate(
  pid: number,
  name: string,
  privilegedKill: (pid: number, signal: 'TERM' | 'KILL') => Promise<CommandResult>,
  signal: 'TERM' | 'KILL',
  isAlive: (pid: number) => Promise<boolean>,
  waitMs: number,
): Promise<KillOutcome> {
  let result: CommandResult
  try {
    result = await privilegedKill(pid, signal)
  } catch (error) {
    return {
      pid,
      name,
      status: 'failed',
      needsElevation: true,
      message: `系统授权执行失败：${errorText(error)}`,
    }
  }

  const output = `${result.stdout}\n${result.stderr}`.trim()
  if (isAccessDenied(output) || result.code !== 0) {
    return {
      pid,
      name,
      status: 'failed',
      needsElevation: true,
      message: `系统授权执行失败：${firstLine(output) || `退出码 ${result.code}`}`,
    }
  }

  if (await waitForExit(isAlive, pid, waitMs)) {
    return { pid, name, status: 'terminated', needsElevation: false, message: '已通过系统授权结束进程' }
  }
  return {
    pid,
    name,
    status: 'still-running',
    needsElevation: false,
    message: '进程仍在运行，可选择"强制结束"',
  }
}

async function gentleKill(
  pid: number,
  name: string,
  options: KillOptions,
  isAlive: (pid: number) => Promise<boolean>,
  waitMs: number,
): Promise<KillOutcome> {
  const attempt = await terminate(pid, 'gentle', options)
  if (attempt.denied) {
    if (options.platform === 'darwin' && options.privilegedKill) {
      return privilegedTerminate(pid, name, options.privilegedKill, 'TERM', isAlive, waitMs)
    }
    return deniedOutcome(pid, name, attempt)
  }

  if (await waitForExit(isAlive, pid, waitMs)) {
    return { pid, name, status: 'terminated', needsElevation: false, message: '进程已退出' }
  }
  return {
    pid,
    name,
    status: 'still-running',
    needsElevation: false,
    message: attempt.failure
      ? `温和终止未生效（${attempt.failure}），进程仍在运行，可选择"强制结束"`
      : '进程仍在运行，可选择"强制结束"',
  }
}

async function forceKill(
  pid: number,
  name: string,
  options: KillOptions,
  isAlive: (pid: number) => Promise<boolean>,
  waitMs: number,
): Promise<KillOutcome> {
  const attempt = await terminate(pid, 'force', options)
  if (attempt.denied) {
    if (options.platform === 'darwin' && options.privilegedKill) {
      return privilegedTerminate(pid, name, options.privilegedKill, 'KILL', isAlive, waitMs)
    }
    return deniedOutcome(pid, name, attempt)
  }

  if (await waitForExit(isAlive, pid, waitMs)) {
    return { pid, name, status: 'terminated', needsElevation: false, message: '已强制结束进程' }
  }
  return {
    pid,
    name,
    status: 'failed',
    needsElevation: false,
    message: attempt.failure ? `强制结束失败：${attempt.failure}` : '强制结束后进程仍在运行',
  }
}

/** 结束进程；任何情况下都返回 KillOutcome，不抛错 */
export async function killProcess(
  pid: number,
  name: string,
  options: KillOptions,
): Promise<KillOutcome> {
  const guard = isBlockedProcess({
    pid,
    name,
    platform: options.platform,
    selfPid: options.selfPid ?? process.pid,
  })
  if (guard.blocked) {
    return { pid, name, status: 'blocked', needsElevation: false, message: guard.reason }
  }

  const isAlive = options.isAlive ?? defaultIsAlive
  const waitMs = normalizeWait(options.gracefulWaitMs)

  try {
    return options.force === true
      ? await forceKill(pid, name, options, isAlive, waitMs)
      : await gentleKill(pid, name, options, isAlive, waitMs)
  } catch (error) {
    return {
      pid,
      name,
      status: 'failed',
      needsElevation: false,
      message: `结束进程失败：${errorText(error)}`,
    }
  }
}
