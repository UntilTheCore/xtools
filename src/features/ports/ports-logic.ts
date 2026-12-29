/**
 * 端口释放页面的纯逻辑：输入校验、最近端口维护、连接摘要、结束结果映射。
 * 不依赖 DOM / React，便于在 node 环境下做单元测试。
 */
import type { AppInfo } from '@shared/app-ipc'
import {
  PORT_MAX,
  PORT_MIN,
  isValidPort,
  type KillOutcome,
  type PortConnection,
  type PortElevationState,
  type PortProcess,
  type PortProtocol,
  type PortState,
} from '@shared/ports-ipc'

/** 最近查询过的端口最多保留 5 个 */
export const RECENT_PORTS_LIMIT = 5

// ── 端口输入校验 ──────────────────────────────────────────────────

export type PortInputCheck =
  | { kind: 'empty' }
  | { kind: 'valid'; port: number }
  | { kind: 'invalid'; message: string }

const DIGITS_ONLY = /^[0-9]+$/

/** 校验用户输入的端口文本；非法输入返回面向用户的中文提示 */
export function checkPortInput(raw: string): PortInputCheck {
  const text = raw.trim()
  if (text.length === 0) return { kind: 'empty' }
  if (!DIGITS_ONLY.test(text)) {
    return { kind: 'invalid', message: `端口号必须是 ${PORT_MIN}–${PORT_MAX} 之间的整数` }
  }
  const port = Number(text)
  if (!isValidPort(port)) {
    return { kind: 'invalid', message: `端口号需在 ${PORT_MIN}–${PORT_MAX} 之间` }
  }
  return { kind: 'valid', port }
}

// ── 最近端口 ──────────────────────────────────────────────────────

/** 清洗持久化来的最近端口：丢弃非法值、去重并截断到 5 个 */
export function normalizeRecentPorts(value: unknown): number[] {
  if (!Array.isArray(value)) return []
  const ports: number[] = []
  for (const item of value) {
    if (!isValidPort(item) || ports.includes(item)) continue
    ports.push(item)
    if (ports.length === RECENT_PORTS_LIMIT) break
  }
  return ports
}

/** 把端口移到列表最前并去重；非法端口不进入列表 */
export function pushRecentPort(list: readonly number[], port: number): number[] {
  const rest = normalizeRecentPorts(list).filter((item) => item !== port)
  if (!isValidPort(port)) return rest
  return [port, ...rest].slice(0, RECENT_PORTS_LIMIT)
}

export function isSamePortList(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((port, index) => port === b[index])
}

// ── 连接摘要 ──────────────────────────────────────────────────────

const PROTOCOL_ORDER: readonly PortProtocol[] = ['TCP', 'UDP']
const STATE_ORDER: readonly PortState[] = ['LISTEN', 'ESTABLISHED', 'OTHER']

export interface ConnectionSummary {
  count: number
  /** 出现过的协议，按 TCP → UDP 排序 */
  protocols: PortProtocol[]
  /** 出现过的状态，按 LISTEN → ESTABLISHED → OTHER 排序 */
  states: PortState[]
  /** 形如 `TCP / UDP · LISTEN、ESTABLISHED` */
  label: string
}

export function summarizeConnections(connections: readonly PortConnection[]): ConnectionSummary {
  const protocols = PROTOCOL_ORDER.filter((protocol) =>
    connections.some((connection) => connection.protocol === protocol),
  )
  const states = STATE_ORDER.filter((state) =>
    connections.some((connection) => connection.state === state),
  )
  const label = [protocols.join(' / '), states.join('、')]
    .filter((part) => part.length > 0)
    .join(' · ')

  return { count: connections.length, protocols, states, label }
}

/** 单条连接的地址文本：`本地 → 远程`；监听态等没有远程端点时只有本地地址 */
export function formatConnectionAddresses(connection: PortConnection): string {
  const local = connection.localAddress.trim()
  const remote = connection.remoteAddress?.trim()
  return remote ? `${local} → ${remote}` : local
}

// ── 结束结果映射 ──────────────────────────────────────────────────

export type KillFeedbackKind =
  | 'terminated'
  | 'still-running'
  | 'needs-elevation'
  | 'blocked'
  | 'failed'

export interface KillFeedback {
  pid: number
  name: string
  kind: KillFeedbackKind
  /** 面向用户的中文说明 */
  message: string
  /** 温和终止未生效，界面应提供"强制结束" */
  canForce: boolean
}

const FALLBACK_MESSAGES: Record<KillFeedbackKind, string> = {
  terminated: '进程已退出',
  'still-running': '进程仍在运行，可选择"强制结束"',
  'needs-elevation': '拒绝访问，需要管理员权限',
  blocked: '该进程受保护，不能结束',
  failed: '结束进程失败',
}

function resolveKind(outcome: KillOutcome): KillFeedbackKind {
  if (outcome.status === 'failed') return outcome.needsElevation ? 'needs-elevation' : 'failed'
  return outcome.status
}

/** 主进程返回的 KillOutcome → 界面反馈状态 */
export function toKillFeedback(outcome: KillOutcome): KillFeedback {
  const kind = resolveKind(outcome)
  const message = outcome.message?.trim()
  return {
    pid: outcome.pid,
    name: outcome.name,
    kind,
    message: message ? message : FALLBACK_MESSAGES[kind],
    canForce: kind === 'still-running',
  }
}

export function toKillFeedbackList(outcomes: readonly KillOutcome[]): KillFeedback[] {
  return outcomes.map(toKillFeedback)
}

/** 是否需要显示"需要管理员权限"横幅 */
export function needsElevationBanner(feedback: readonly KillFeedback[]): boolean {
  return feedback.some((item) => item.kind === 'needs-elevation')
}

/** 结束进程后重新扫描仍被占用：提示可能被守护进程重启 */
export function needsGuardianHint(
  outcomes: readonly KillOutcome[],
  processes: readonly PortProcess[],
): boolean {
  return outcomes.length > 0 && processes.length > 0
}

// ── 目标筛选 ──────────────────────────────────────────────────────

/** 可以结束的目标（排除命中保护名单的进程） */
export function killableProcesses(processes: readonly PortProcess[]): PortProcess[] {
  return processes.filter((process) => !process.blocked)
}

/** 目标中含系统目录进程时，确认框需要额外勾选 */
export function requiresSystemDirConfirm(targets: readonly PortProcess[]): boolean {
  return targets.some((target) => target.systemDir)
}

/** 当前权限级别的展示文案 */
export function formatElevationLabel(elevated: boolean | null): string {
  if (elevated === null) return '未知'
  return elevated ? '管理员' : '普通权限'
}

/**
 * 页面展示用的权限状态：首次扫描前以 `xtools:app:info` 的 AppInfo 为准，
 * 扫描完成后用扫描结果里的 `elevation` 刷新。
 */
export function resolveElevation(
  scanned: PortElevationState | null | undefined,
  appInfo: AppInfo | null,
): PortElevationState | null {
  if (scanned) return scanned
  if (!appInfo) return null
  return {
    platform: appInfo.platform,
    elevated: appInfo.elevated,
    canRelaunchAsAdmin: appInfo.canRelaunchAsAdmin,
  }
}
