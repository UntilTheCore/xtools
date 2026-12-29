/**
 * 端口释放 IPC 契约（主进程与渲染进程共用）。
 *
 * 渲染层通过 `window.xtools.invoke(PORTS_CHANNELS.scan | kill | killAll, payload)` 调用，
 * 请求 / 响应类型即本文件定义的内容；主进程实现在 `electron/ipc/ports.ts`。
 *
 * 约定：
 * - 地址字段均为可直接展示的字符串（形如 `127.0.0.1:3000`、`[::1]:3000`、`*:3000`）。
 * - 一次只查询一个端口；结果按 PID 聚合为 `PortProcess`，同时保留平铺的 `connections`。
 * - 最近查询过的端口由渲染层通过设置（`recentPorts`）持久化，主进程不写设置。
 */

export const PORTS_CHANNELS = {
  /** 查询指定端口的占用进程 */
  scan: 'xtools:ports:scan',
  /** 结束单个进程 */
  kill: 'xtools:ports:kill',
  /** 结束该端口的全部占用进程 */
  killAll: 'xtools:ports:killAll',
} as const

export type PortsChannel = (typeof PORTS_CHANNELS)[keyof typeof PORTS_CHANNELS]

/** 端口号合法区间（含两端） */
export const PORT_MIN = 1
export const PORT_MAX = 65535

/** 端口号是否为 1–65535 的整数（主进程与渲染层共用同一校验） */
export function isValidPort(port: unknown): port is number {
  return typeof port === 'number' && Number.isInteger(port) && port >= PORT_MIN && port <= PORT_MAX
}

// ── 扫描 ──────────────────────────────────────────────────────────

export type PortProtocol = 'TCP' | 'UDP'
export type PortState = 'LISTEN' | 'ESTABLISHED' | 'OTHER'

/** 单条连接（监听 / 已建立 / 其他） */
export interface PortConnection {
  /** 占用该连接的进程 PID */
  pid: number
  protocol: PortProtocol
  state: PortState
  /** 本地地址，形如 `0.0.0.0:3000` */
  localAddress: string
  /** 远程地址；监听态与 UDP 没有远程端点时缺省 */
  remoteAddress?: string
}

/** 按 PID 聚合后的占用进程 */
export interface PortProcess {
  pid: number
  /** 进程名；读不到时为 `未知进程` */
  name: string
  /** 可执行文件路径；读不到时缺省 */
  exePath?: string
  /** `app.getFileIcon` 得到的图标 data URL；读不到路径或图标时缺省，界面应显示占位图标 */
  iconDataUrl?: string
  /** 名称 / 路径 / 图标读不到，需要提权才能查看完整信息 */
  needsElevationForInfo: boolean
  /** 命中系统进程黑名单，禁止结束 */
  blocked: boolean
  /** 禁止结束的原因（中文），仅 `blocked` 为 true 时有值 */
  blockedReason?: string
  /** 可执行文件位于系统目录，结束前需要额外二次确认 */
  systemDir: boolean
  /** 该进程占用该端口的全部连接 */
  connections: PortConnection[]
}

/** 当前权限级别（结构与 `electron/services/elevation.ts` 的 `ElevationState` 一致） */
export interface PortElevationState {
  platform: NodeJS.Platform
  /** 当前是否已具备管理员 / root 权限 */
  elevated: boolean
  /** 是否支持"以管理员身份重启"（仅 Windows） */
  canRelaunchAsAdmin: boolean
}

export interface PortsScanRequest {
  /** 1–65535 的整数；非法值主进程会 reject */
  port: number
}

export interface PortsScanResult {
  port: number
  /** 按 PID 聚合的占用进程；端口空闲时为空数组 */
  processes: PortProcess[]
  /** 平铺的全部连接 */
  connections: PortConnection[]
  /** 扫描过程中的提示（如信息读不到、可能隐藏了其他用户的进程） */
  warnings: string[]
  elevation: PortElevationState
  /** 扫描完成时间（ISO 8601） */
  scannedAt: string
}

// ── 结束进程 ──────────────────────────────────────────────────────

export type KillStatus =
  /** 进程已退出 */
  | 'terminated'
  /** 温和终止后进程仍在运行，界面应提供"强制结束" */
  | 'still-running'
  /** 结束失败（如拒绝访问） */
  | 'failed'
  /** 命中保护名单，未执行任何结束操作 */
  | 'blocked'

export interface KillOutcome {
  pid: number
  name: string
  status: KillStatus
  /** 需要管理员权限 / 系统授权才能结束 */
  needsElevation: boolean
  /** 面向用户的中文说明 */
  message?: string
}

export interface PortsKillRequest {
  pid: number
  /** 进程名，用于黑名单匹配 */
  name: string
  /** 触发本次结束的端口 */
  port: number
  /** 为 true 时跳过温和终止，直接强制结束 */
  force?: boolean
}

/** "全部解除"中的单个目标 */
export interface PortsKillTarget {
  pid: number
  name: string
}

export interface PortsKillAllRequest {
  /** 触发本次结束的端口 */
  port: number
  targets: PortsKillTarget[]
  force?: boolean
}
