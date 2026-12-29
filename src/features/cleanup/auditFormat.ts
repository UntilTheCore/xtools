import type { AuditEntry, AuditResult } from '@shared/audit-ipc'
import { formatBytes } from '@/lib/format'

/** 清理页审计弹窗一次读取的最新条目数上限。 */
export const AUDIT_READ_LIMIT = 200

export function auditResultLabel(result: AuditResult): string {
  switch (result) {
    case 'success':
      return '成功'
    case 'partial':
      return '部分完成'
    case 'failed':
      return '失败'
    case 'cancelled':
      return '已取消'
    default:
      return '未知'
  }
}

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

/** 本地时区的「YYYY-MM-DD HH:mm:ss」；无法解析时原样返回。 */
export function formatAuditTime(ts: string): string {
  if (!ts) return '—'
  const date = new Date(ts)
  if (Number.isNaN(date.getTime())) return ts
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
    `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
  )
}

/** 是否永久删除。 */
export function formatAuditPermanent(entry: AuditEntry): string {
  return entry.permanent ? '永久' : '回收站'
}

/**
 * 审计条目的删除大小：读取 `detail.freedBytes`，缺失或非数值时显示 `—`。
 * 永久删除为删除文件大小之和；回收站为移入前统计的大小。
 */
export function formatAuditSize(entry: AuditEntry): string {
  const value = entry.detail?.freedBytes
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—'
  return formatBytes(value)
}

function timeValue(entry: AuditEntry): number {
  const value = Date.parse(entry.ts)
  return Number.isFinite(value) ? value : Number.MIN_SAFE_INTEGER
}

/** 最新在前；时间相同或无法解析时保持原有顺序。 */
export function sortNewestFirst(entries: readonly AuditEntry[]): AuditEntry[] {
  return [...entries].sort((a, b) => timeValue(b) - timeValue(a))
}

export interface AuditRow {
  key: string
  time: string
  target: string
  size: string
  result: AuditResult
  resultLabel: string
  permanent: string
}

/** 审计条目转成表格行：按时间最新在前排序并补齐展示文案。 */
export function toAuditRows(entries: readonly AuditEntry[]): AuditRow[] {
  return sortNewestFirst(entries).map((entry, index) => ({
    key: `${index}:${entry.ts}:${entry.target}`,
    time: formatAuditTime(entry.ts),
    target: entry.target || '—',
    size: formatAuditSize(entry),
    result: entry.result,
    resultLabel: auditResultLabel(entry.result),
    permanent: formatAuditPermanent(entry),
  }))
}
