/**
 * 端口占用扫描（纯 Node 实现，不依赖 electron，便于单元测试）。
 *
 * - Windows：`Get-NetTCPConnection` / `Get-NetUDPEndpoint` + `Get-CimInstance Win32_Process`
 * - macOS：`lsof -nP -i :<port>` + `ps -p <pid> -o comm=`
 *
 * 任何命令失败都不抛错：返回已拿到的数据，并在 `warnings` 中说明。
 */
import { spawn } from 'node:child_process'

export type PortProtocol = 'TCP' | 'UDP'
export type PortState = 'LISTEN' | 'ESTABLISHED' | 'OTHER'

export interface ConnectionInfo {
  pid: number
  protocol: PortProtocol
  state: PortState
  localAddress: string
  remoteAddress?: string
}

export interface ProcessInfo {
  pid: number
  /** 读不到时为 '未知进程' */
  name: string
  exePath?: string
  needsElevationForInfo: boolean
}

export interface CommandResult {
  code: number
  stdout: string
  stderr: string
}

export type RunCommand = (cmd: string, args: string[]) => Promise<CommandResult>

export interface ScanPortsOptions {
  platform: NodeJS.Platform
  /** 命令执行器；测试可注入 */
  run?: RunCommand
  /** 单条命令超时（毫秒），仅作用于默认执行器 */
  timeoutMs?: number
}

export interface ScanPortResult {
  connections: ConnectionInfo[]
  processes: ProcessInfo[]
  warnings: string[]
}

const DEFAULT_TIMEOUT_MS = 10_000
const UNKNOWN_PROCESS_NAME = '未知进程'
const POWERSHELL_ARGS = ['-NoProfile', '-NonInteractive', '-Command']

// ── 工具函数 ──────────────────────────────────────────────────────

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** `ConvertTo-Json` 只有一行时返回单个对象，多行时返回数组；空管道输出空串 */
function parseJsonRows(json: string): Record<string, unknown>[] {
  const trimmed = json.trim()
  if (!trimmed) return []
  let parsed: unknown
  try {
    parsed = JSON.parse(trimmed)
  } catch {
    return []
  }
  if (Array.isArray(parsed)) return parsed.filter(isRecord)
  return isRecord(parsed) ? [parsed] : []
}

function toText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function toNumber(value: unknown): number {
  if (typeof value === 'number') return value
  if (typeof value === 'string' && value.trim() !== '') return Number(value)
  return Number.NaN
}

function toPid(value: unknown): number | undefined {
  const pid = toNumber(value)
  return Number.isInteger(pid) && pid >= 0 ? pid : undefined
}

/** IPv6 地址加方括号，避免与端口冒号混淆 */
function formatEndpoint(address: string, port: number): string {
  return address.includes(':') ? `[${address}]:${port}` : `${address}:${port}`
}

function baseName(filePath: string): string {
  const parts = filePath.split(/[\\/]/)
  return parts[parts.length - 1] ?? ''
}

async function exec(run: RunCommand, cmd: string, args: string[]): Promise<CommandResult> {
  try {
    return await run(cmd, args)
  } catch (error) {
    return { code: -1, stdout: '', stderr: errorText(error) }
  }
}

function isJsonPayload(text: string): boolean {
  const trimmed = text.trim()
  if (!trimmed) return true
  try {
    JSON.parse(trimmed)
    return true
  } catch {
    return false
  }
}

/**
 * 记录命令层面的问题。
 *
 * 端口空闲时 PowerShell 输出为空且退出码为 1（`Get-Net*` 找不到匹配行），这不算失败，
 * 因此只按 stderr 与输出是否可解析来判断（macOS 的 lsof 同样以退出码 1 表示无匹配，另行处理）。
 */
function reportFailure(result: CommandResult, label: string, warnings: string[]): void {
  const stderr = result.stderr.trim()
  if (stderr) {
    warnings.push(`${label}失败：${stderr}`)
    return
  }
  if (!isJsonPayload(result.stdout)) warnings.push(`${label}失败：命令输出无法解析`)
}

const UTF8_DECODER = new TextDecoder('utf-8', { fatal: true })
let legacyDecoder: TextDecoder | null | undefined

/**
 * 解码命令输出。
 *
 * Windows 的 powershell 按系统代码页输出，中文环境下是 GBK 而非 UTF-8，
 * 直接按 UTF-8 解码会让进程名与路径变成乱码，因此先严格按 UTF-8 解码，失败再回退 GBK。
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

function createDefaultRun(timeoutMs: number): RunCommand {
  return (cmd, args) =>
    new Promise<CommandResult>((resolve) => {
      const stdout: Buffer[] = []
      const stderr: Buffer[] = []
      let settled = false
      let timer: ReturnType<typeof setTimeout> | undefined

      const finish = (result: CommandResult): void => {
        if (settled) return
        settled = true
        if (timer) clearTimeout(timer)
        resolve(result)
      }

      const child = spawn(cmd, args, { windowsHide: true })
      timer = setTimeout(() => {
        child.kill()
        finish({
          code: -1,
          stdout: decodeCommandOutput(stdout),
          stderr: `${decodeCommandOutput(stderr)}\n命令超时（${timeoutMs}ms）`,
        })
      }, timeoutMs)

      child.stdout?.on('data', (chunk: Buffer) => {
        stdout.push(chunk)
      })
      child.stderr?.on('data', (chunk: Buffer) => {
        stderr.push(chunk)
      })
      child.on('error', (error) =>
        finish({
          code: -1,
          stdout: decodeCommandOutput(stdout),
          stderr: `${decodeCommandOutput(stderr)}${errorText(error)}`,
        }),
      )
      child.on('close', (code) =>
        finish({
          code: code ?? 0,
          stdout: decodeCommandOutput(stdout),
          stderr: decodeCommandOutput(stderr),
        }),
      )
    })
}

// ── Windows 解析 ─────────────────────────────────────────────────

/**
 * .NET `TcpState` 枚举值。
 * `ConvertTo-Json` 会把枚举序列化成数字（Windows PowerShell 5.1 与 PowerShell 7 均如此），
 * 少数环境下才是名字字符串，两种都要能解析。
 */
const WINDOWS_TCP_STATE_NAMES: Record<number, string> = {
  1: 'Closed',
  2: 'Listen',
  3: 'SynSent',
  4: 'SynReceived',
  5: 'Established',
  6: 'FinWait1',
  7: 'FinWait2',
  8: 'CloseWait',
  9: 'LastAck',
  10: 'Closing',
  11: 'TimeWait',
  12: 'DeleteTCB',
  13: 'Bound',
}

function readWindowsState(value: unknown): string {
  if (typeof value === 'number') return WINDOWS_TCP_STATE_NAMES[value] ?? ''
  return toText(value)
}

function mapWindowsState(state: string): PortState {
  const lower = state.toLowerCase()
  if (lower === 'listen') return 'LISTEN'
  if (lower === 'established') return 'ESTABLISHED'
  return 'OTHER'
}

/**
 * 解析 `Get-NetTCPConnection` / `Get-NetUDPEndpoint` 的 `ConvertTo-Json -Compress` 输出。
 *
 * `protocol` 省略时按行推断：带 `State` 列的是 TCP（`Get-NetUDPEndpoint` 没有该列），否则为 UDP。
 */
export function parseWindowsConnections(json: string, protocol?: PortProtocol): ConnectionInfo[] {
  const connections: ConnectionInfo[] = []
  for (const row of parseJsonRows(json)) {
    const pid = toPid(row.OwningProcess)
    const localAddress = toText(row.LocalAddress)
    const localPort = toNumber(row.LocalPort)
    if (pid === undefined || !localAddress || !Number.isInteger(localPort)) continue

    const hasState = row.State !== undefined && row.State !== null
    const resolvedProtocol: PortProtocol = protocol ?? (hasState ? 'TCP' : 'UDP')
    const state = mapWindowsState(readWindowsState(row.State))

    const connection: ConnectionInfo = {
      pid,
      protocol: resolvedProtocol,
      state,
      localAddress: formatEndpoint(localAddress, localPort),
    }

    const remoteAddress = toText(row.RemoteAddress)
    const remotePort = toNumber(row.RemotePort)
    if (
      resolvedProtocol === 'TCP' &&
      state !== 'LISTEN' &&
      remoteAddress &&
      Number.isInteger(remotePort) &&
      remotePort > 0
    ) {
      connection.remoteAddress = formatEndpoint(remoteAddress, remotePort)
    }

    connections.push(connection)
  }
  return connections
}

/**
 * 解析 `Get-CimInstance Win32_Process | Select-Object ProcessId,Name,ExecutablePath` 的输出。
 * `ExecutablePath` 读不到（需要提权或进程已退出）时 `needsElevationForInfo` 为 true。
 */
export function parseWindowsProcesses(json: string): ProcessInfo[] {
  const processes: ProcessInfo[] = []
  for (const row of parseJsonRows(json)) {
    const pid = toPid(row.ProcessId ?? row.Pid ?? row.pid)
    if (pid === undefined) continue

    const name = toText(row.Name)
    const exePath = toText(row.ExecutablePath)
    processes.push({
      pid,
      name: name || UNKNOWN_PROCESS_NAME,
      exePath: exePath || undefined,
      needsElevationForInfo: !name || !exePath,
    })
  }
  return processes
}

// ── macOS 解析 ───────────────────────────────────────────────────

function normalizeProtocol(token: string): PortProtocol | undefined {
  const upper = token.toUpperCase()
  if (upper === 'TCP') return 'TCP'
  if (upper === 'UDP') return 'UDP'
  return undefined
}

interface LsofRow {
  pid: number
  node: string
  name: string
}

/**
 * lsof 表格行：COMMAND PID USER FD TYPE DEVICE SIZE/OFF NODE NAME。
 * 命令名可能含空格，因此按"PID 列 + 其后 7 列 + 协议列"定位，而不是从头按列切分。
 */
function splitLsofRow(line: string): LsofRow | null {
  const tokens = line.split(/\s+/).filter((token) => token.length > 0)
  for (let index = 0; index + 7 < tokens.length; index += 1) {
    if (!/^\d+$/.test(tokens[index])) continue
    const node = tokens[index + 6]
    const name = tokens.slice(index + 7).join(' ')
    if (!normalizeProtocol(node) && !normalizeProtocol(name.split(' ')[0] ?? '')) continue
    return { pid: Number(tokens[index]), node, name }
  }
  return null
}

/**
 * 解析 `lsof -nP -i :<port>` 输出。
 * 协议取 NODE 列（TCP / UDP），其次取 NAME 首词；TYPE 列只区分 IPv4 / IPv6，无法区分协议。
 * 状态取 NAME 末尾的括号标记，本地 / 远程地址取 NAME 中 `->` 两侧。
 */
export function parseLsofOutput(text: string): ConnectionInfo[] {
  const connections: ConnectionInfo[] = []
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('COMMAND')) continue

    const row = splitLsofRow(line)
    if (!row) continue

    const stateMatch = /\(([^)]+)\)\s*$/.exec(row.name)
    const stateText = stateMatch ? stateMatch[1].toUpperCase() : ''
    const state: PortState =
      stateText === 'LISTEN' ? 'LISTEN' : stateText === 'ESTABLISHED' ? 'ESTABLISHED' : 'OTHER'

    const nameWithoutState = (stateMatch ? row.name.slice(0, stateMatch.index) : row.name).trim()
    const addressPart = nameWithoutState.replace(/^(TCP|UDP)\s+/i, '').trim()
    if (!addressPart) continue

    const arrow = addressPart.indexOf('->')
    const localAddress = (arrow >= 0 ? addressPart.slice(0, arrow) : addressPart).trim()
    const remoteAddress = arrow >= 0 ? addressPart.slice(arrow + 2).trim() : ''
    if (!localAddress) continue

    const connection: ConnectionInfo = {
      pid: row.pid,
      protocol: normalizeProtocol(row.node) ?? normalizeProtocol(row.name.split(' ')[0] ?? '') ?? 'TCP',
      state,
      localAddress,
    }
    if (remoteAddress) connection.remoteAddress = remoteAddress
    connections.push(connection)
  }
  return connections
}

// ── 扫描 ─────────────────────────────────────────────────────────

function tcpScript(port: number): string {
  return `Get-NetTCPConnection -LocalPort ${port} -ErrorAction SilentlyContinue | Select-Object LocalAddress,LocalPort,RemoteAddress,RemotePort,State,OwningProcess | ConvertTo-Json -Compress`
}

function udpScript(port: number): string {
  return `Get-NetUDPEndpoint -LocalPort ${port} -ErrorAction SilentlyContinue | Select-Object LocalAddress,LocalPort,OwningProcess | ConvertTo-Json -Compress`
}

function processScript(pid: number): string {
  return `Get-CimInstance Win32_Process -Filter "ProcessId=${pid}" | Select-Object ProcessId,Name,ExecutablePath | ConvertTo-Json -Compress`
}

async function scanWindowsConnections(
  port: number,
  run: RunCommand,
  warnings: string[],
): Promise<ConnectionInfo[]> {
  const connections: ConnectionInfo[] = []

  const tcp = await exec(run, 'powershell', [...POWERSHELL_ARGS, tcpScript(port)])
  reportFailure(tcp, '读取 TCP 连接', warnings)
  connections.push(...parseWindowsConnections(tcp.stdout, 'TCP'))

  const udp = await exec(run, 'powershell', [...POWERSHELL_ARGS, udpScript(port)])
  reportFailure(udp, '读取 UDP 连接', warnings)
  connections.push(...parseWindowsConnections(udp.stdout, 'UDP'))

  return connections
}

function isRoot(): boolean {
  return process.getuid?.() === 0
}

async function scanDarwinConnections(
  port: number,
  run: RunCommand,
  warnings: string[],
): Promise<ConnectionInfo[]> {
  const result = await exec(run, 'lsof', ['-nP', '-i', `:${port}`])
  const connections = parseLsofOutput(result.stdout)

  if (connections.length === 0) {
    // lsof 无匹配时退出码为 1 且 stderr 为空，这不算失败
    if (result.code !== 0 && result.stderr.trim()) {
      warnings.push(`读取端口占用失败：${result.stderr.trim()}`)
    }
    if (!isRoot()) {
      warnings.push('未扫描到任何占用进程；若端口被其他用户的进程占用，需要系统授权后才能看到')
    }
  }

  return connections
}

interface ProcessLookup {
  info: ProcessInfo | null
  failure?: string
}

async function lookupWindowsProcess(pid: number, run: RunCommand): Promise<ProcessLookup> {
  const result = await exec(run, 'powershell', [...POWERSHELL_ARGS, processScript(pid)])
  const rows = parseWindowsProcesses(result.stdout)
  const info = rows.find((row) => row.pid === pid) ?? rows[0]
  if (!info) return { info: null, failure: result.stderr.trim() || undefined }
  return { info }
}

async function lookupDarwinProcess(pid: number, run: RunCommand): Promise<ProcessLookup> {
  const result = await exec(run, 'ps', ['-p', String(pid), '-o', 'comm='])
  const exePath = result.stdout.trim().split(/\r?\n/)[0]?.trim() ?? ''
  if (!exePath) return { info: null, failure: result.stderr.trim() || undefined }
  return {
    info: {
      pid,
      name: baseName(exePath) || UNKNOWN_PROCESS_NAME,
      exePath,
      needsElevationForInfo: false,
    },
  }
}

/** 每个唯一 PID 聚合出一条 ProcessInfo；读不到时标注"需提权"并追加提示 */
async function collectProcesses(
  connections: ConnectionInfo[],
  platform: NodeJS.Platform,
  run: RunCommand,
  warnings: string[],
): Promise<ProcessInfo[]> {
  const pids: number[] = []
  for (const connection of connections) {
    if (!pids.includes(connection.pid)) pids.push(connection.pid)
  }

  const processes: ProcessInfo[] = []
  for (const pid of pids) {
    const lookup =
      platform === 'win32'
        ? await lookupWindowsProcess(pid, run)
        : platform === 'darwin'
          ? await lookupDarwinProcess(pid, run)
          : { info: null }

    if (!lookup.info) {
      processes.push({ pid, name: UNKNOWN_PROCESS_NAME, needsElevationForInfo: true })
      warnings.push(
        lookup.failure
          ? `无法读取进程 ${pid} 的信息：${lookup.failure}`
          : `无法读取进程 ${pid} 的信息，可能需要管理员权限`,
      )
      continue
    }

    processes.push(lookup.info)
    if (lookup.info.needsElevationForInfo) {
      warnings.push(`进程 ${pid} 的信息不完整，可能需要管理员权限`)
    }
  }

  return processes
}

export async function scanPort(port: number, options: ScanPortsOptions): Promise<ScanPortResult> {
  const warnings: string[] = []
  const platform = options.platform
  const run = options.run ?? createDefaultRun(options.timeoutMs ?? DEFAULT_TIMEOUT_MS)

  let connections: ConnectionInfo[] = []
  if (platform === 'win32') {
    connections = await scanWindowsConnections(port, run, warnings)
  } else if (platform === 'darwin') {
    connections = await scanDarwinConnections(port, run, warnings)
  } else {
    warnings.push('当前平台暂不支持端口占用扫描')
  }

  const processes = await collectProcesses(connections, platform, run, warnings)
  return { connections, processes, warnings }
}
