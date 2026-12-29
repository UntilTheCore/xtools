export type AuditType = 'delete'
export type AuditResult = 'success' | 'partial' | 'failed' | 'cancelled'

export interface AuditEntry {
  ts: string // ISO 8601
  type: AuditType
  target: string // 被删除的绝对路径
  result: AuditResult
  reason?: string // 失败原因
  permanent?: boolean // 是否永久删除
  detail?: Record<string, number | string | boolean>
}

export const AUDIT_CHANNELS = {
  read: 'xtools:audit:read',
  clear: 'xtools:audit:clear',
} as const
