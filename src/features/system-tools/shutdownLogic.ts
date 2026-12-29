/**
 * 定时关机页面的纯逻辑：时间解析、目标时刻计算与展示文案。
 * 不依赖 DOM / React，便于在 node 环境下做单元测试。
 */
import type {
  OpenFailureLogResult,
  ShutdownFailureNotice,
  ShutdownImmediateRequest,
} from '@shared/shutdown-ipc'

/** 快速填充预设（分钟） */
export const PRESET_MINUTES = [30, 45, 60] as const
/** 推迟一次增加的分钟数 */
export const POSTPONE_MINUTES = 10
/** 进入关机前提醒的剩余时间 */
export const WARNING_LEAD_MS = 60_000
/** 关机时刻选择步进（分钟） */
export const CLOCK_STEP_MINUTES = 5
const MINUTE_MS = 60_000
const CLOCK_STEP_MS = CLOCK_STEP_MINUTES * MINUTE_MS

export const FAILURE_NOTICE_MESSAGES: Record<ShutdownFailureNotice['kind'], string> = {
  'shutdown-failed': '关机失败，请查看日志',
  'log-write-failed': '关机失败，且日志写入失败',
}

export type FailureLogFeedback = 'empty' | 'error'

export const FAILURE_LOG_FEEDBACK_MESSAGES: Record<FailureLogFeedback, string> = {
  empty: '暂无日志',
  error: '无法打开日志',
}

/** 失败提示只展示精确文案，不暴露阶段、错误码或原始原因 */
export function failureNoticeMessage(kind: ShutdownFailureNotice['kind']): string {
  return FAILURE_NOTICE_MESSAGES[kind]
}

/** 同一失败提示 id 只处理一次；新 id 仍应显示 */
export function shouldShowFailureNotice(
  notice: ShutdownFailureNotice | null,
  dismissedIds: ReadonlySet<number>,
): notice is ShutdownFailureNotice {
  return notice !== null && !dismissedIds.has(notice.id)
}

/** 立即关机仅使用本次确认的强制开关；非 Windows 平台始终传 false */
export function buildImmediateShutdownRequest(
  force: boolean,
  forceSupported: boolean,
): ShutdownImmediateRequest {
  return { force: forceSupported ? force : false }
}

/** 打开日志结果映射：opened / revealed 不显示额外消息 */
export function failureLogFeedback(
  status: OpenFailureLogResult['status'] | 'error',
): FailureLogFeedback | null {
  if (status === 'empty') return 'empty'
  if (status === 'failed' || status === 'error') return 'error'
  return null
}

export interface ClockTarget {
  /** 目标时刻（epoch 毫秒） */
  at: number
  /** 所选时刻今天已过，顺延到明天 */
  nextDay: boolean
}

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

/** 将 `HH:mm` 向上规整到五分钟刻度；跨午夜时回到 `00:00`，格式非法返回 null */
export function normalizeClockTime(value: string): string | null {
  const match = /^(\d{2}):(\d{2})$/.exec(value.trim())
  if (!match) return null

  const hours = Number(match[1])
  const minutes = Number(match[2])
  if (hours > 23 || minutes > 59) return null

  const roundedMinutes =
    Math.ceil((hours * 60 + minutes) / CLOCK_STEP_MINUTES) * CLOCK_STEP_MINUTES
  const normalizedMinutes = roundedMinutes % (24 * 60)
  return `${pad(Math.floor(normalizedMinutes / 60))}:${pad(normalizedMinutes % 60)}`
}

/** 解析并规整 `HH:mm`；今天已过的时刻顺延到明天，格式非法返回 null */
export function resolveClockTarget(value: string, now: number): ClockTarget | null {
  const normalized = normalizeClockTime(value)
  if (!normalized) return null

  const hours = Number(normalized.slice(0, 2))
  const minutes = Number(normalized.slice(3, 5))

  const target = new Date(now)
  target.setHours(hours, minutes, 0, 0)
  if (target.getTime() > now) return { at: target.getTime(), nextDay: false }

  target.setDate(target.getDate() + 1)
  return { at: target.getTime(), nextDay: true }
}

/** 按当前时间加指定分钟，并向上对齐到五分钟刻度 */
export function presetTargetAt(now: number, minutes: number): number {
  return Math.ceil((now + minutes * MINUTE_MS) / CLOCK_STEP_MS) * CLOCK_STEP_MS
}

/** `HH:mm` */
export function formatClockTime(ms: number): string {
  const date = new Date(ms)
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** 新任务显示到分钟；旧的非整分钟任务保留秒，避免展示时刻与实际执行时刻不一致 */
function formatTargetClockTime(at: number): string {
  const date = new Date(at)
  const clock = formatClockTime(at)
  return date.getSeconds() === 0 && date.getMilliseconds() === 0
    ? clock
    : `${clock}:${pad(date.getSeconds())}`
}

/** 相对当前日期的时刻文案：`今天 08:00` / `明天 08:00` / `12-20 08:00` */
export function formatTargetTime(at: number, now: number): string {
  const target = new Date(at)
  const today = new Date(now)
  const startOfDay = (date: Date): number =>
    new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
  const dayDiff = Math.round((startOfDay(target) - startOfDay(today)) / 86_400_000)
  const clock = formatTargetClockTime(at)

  if (dayDiff === 0) return `今天 ${clock}`
  if (dayDiff === 1) return `明天 ${clock}`
  return `${pad(target.getMonth() + 1)}-${pad(target.getDate())} ${clock}`
}
