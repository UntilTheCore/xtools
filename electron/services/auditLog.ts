import { appendFile, mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { AuditEntry } from '../shared/audit-ipc'

export const AUDIT_MAX_ENTRIES = 2000
export const AUDIT_MAX_AGE_DAYS = 90

const READ_DEFAULT_LIMIT = 500
const DAY_MS = 24 * 60 * 60 * 1000

/** 串行化所有读写，避免并发追加时行交错或文件损坏 */
let queue: Promise<void> = Promise.resolve()

function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const result = queue.then(task)
  queue = result.then(
    () => undefined,
    () => undefined,
  )
  return result
}

export function auditLogPath(userDataDir: string): string {
  return join(userDataDir, 'logs', 'audit.jsonl')
}

function parseLine(line: string): AuditEntry | null {
  const trimmed = line.trim()
  if (!trimmed) return null
  try {
    const parsed: unknown = JSON.parse(trimmed)
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null
    const entry = parsed as AuditEntry
    // 仅保留删除记录，历史版本写入的结束进程记录直接忽略
    return entry.type === 'delete' ? entry : null
  } catch {
    return null
  }
}

function parseAll(raw: string): AuditEntry[] {
  const entries: AuditEntry[] = []
  for (const line of raw.split('\n')) {
    const entry = parseLine(line)
    if (entry) entries.push(entry)
  }
  return entries
}

function normalizeLimit(limit: number): number {
  return Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : READ_DEFAULT_LIMIT
}

function serialize(entries: AuditEntry[]): string {
  return entries.length > 0 ? `${entries.map((entry) => JSON.stringify(entry)).join('\n')}\n` : ''
}

/** 丢弃超龄与超出条数上限的记录；无内容可丢弃时不重写文件 */
async function rotate(logPath: string): Promise<void> {
  const entries = parseAll(await readFile(logPath, 'utf8'))
  const cutoff = Date.now() - AUDIT_MAX_AGE_DAYS * DAY_MS
  const fresh = entries.filter((entry) => {
    const ts = Date.parse(entry.ts)
    return !Number.isFinite(ts) || ts >= cutoff
  })
  const kept =
    fresh.length > AUDIT_MAX_ENTRIES ? fresh.slice(fresh.length - AUDIT_MAX_ENTRIES) : fresh
  if (kept.length === entries.length) return

  const temp = `${logPath}.tmp`
  await writeFile(temp, serialize(kept), 'utf8')
  await rename(temp, logPath)
}

export function appendAudit(logPath: string, entry: AuditEntry): Promise<void> {
  return enqueue(async () => {
    await mkdir(dirname(logPath), { recursive: true })
    await appendFile(logPath, `${JSON.stringify(entry)}\n`, 'utf8')
    try {
      await rotate(logPath)
    } catch (error) {
      // 滚动失败时保留刚写入的一行，避免静默丢失记录
      console.error('[xtools] 审计日志滚动失败，已保留最新记录：', error)
    }
  })
}

export function readAudit(logPath: string, limit?: number): Promise<AuditEntry[]> {
  return enqueue(async () => {
    let raw: string
    try {
      raw = await readFile(logPath, 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
      throw error
    }
    return parseAll(raw).reverse().slice(0, normalizeLimit(limit ?? READ_DEFAULT_LIMIT))
  })
}

export function clearAudit(logPath: string): Promise<void> {
  return enqueue(async () => {
    await mkdir(dirname(logPath), { recursive: true })
    await writeFile(logPath, '', 'utf8')
  })
}
