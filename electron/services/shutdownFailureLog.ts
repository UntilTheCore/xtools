import { mkdir, open, readFile, rename } from 'node:fs/promises'
import { dirname, join } from 'node:path'

export const SHUTDOWN_FAILURE_MAX_ENTRIES = 2000
export const SHUTDOWN_FAILURE_MAX_AGE_DAYS = 30
export const SHUTDOWN_FAILURE_REASON_MAX_CODE_POINTS = 1000

const READ_DEFAULT_LIMIT = 500
const DAY_MS = 24 * 60 * 60 * 1000

export const SHUTDOWN_FAILURE_ORIGINS = ['scheduled', 'immediate', 'startup'] as const
export type ShutdownFailureOrigin = (typeof SHUTDOWN_FAILURE_ORIGINS)[number]

export const SHUTDOWN_FAILURE_STAGES = [
  'graceful',
  'final-shutdown',
  'force-retry',
  'task-restore',
  'recovery',
] as const
export type ShutdownFailureStage = (typeof SHUTDOWN_FAILURE_STAGES)[number]

export interface ShutdownFailureEntry {
  /** ISO 8601 时间 */
  ts: string
  origin: ShutdownFailureOrigin
  stage: ShutdownFailureStage
  code: number | string | null
  reason: string
}

export interface ShutdownFailureFileHandle {
  write(
    buffer: Uint8Array,
    offset: number,
    length: number,
  ): Promise<{ bytesWritten: number }>
  sync(): Promise<void>
  close(): Promise<void>
}

export interface ShutdownFailureLogDependencies {
  mkdir(path: string, options: { recursive: true }): Promise<unknown>
  open(path: string, flags: 'a' | 'w'): Promise<ShutdownFailureFileHandle>
  readFile(path: string, encoding: 'utf8'): Promise<string>
  rename(oldPath: string, newPath: string): Promise<void>
  now(): number
  consoleError(...args: unknown[]): void
}

export interface ShutdownFailureLogOptions {
  dependencies?: Partial<ShutdownFailureLogDependencies>
}

const defaultDependencies: ShutdownFailureLogDependencies = {
  mkdir: (path, options) => mkdir(path, options),
  open: async (path, flags) => {
    const handle = await open(path, flags)
    return {
      write: (buffer, offset, length) => handle.write(buffer, offset, length),
      sync: () => handle.sync(),
      close: () => handle.close(),
    }
  },
  readFile: (path, encoding) => readFile(path, encoding),
  rename: (oldPath, newPath) => rename(oldPath, newPath),
  now: Date.now,
  consoleError: (...args) => console.error(...args),
}

/** 串行化所有读写，避免并发追加或轮转时相互干扰 */
let queue: Promise<void> = Promise.resolve()

function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const result = queue.then(task)
  queue = result.then(
    () => undefined,
    () => undefined,
  )
  return result
}

function resolveDependencies(
  options: ShutdownFailureLogOptions = {},
): ShutdownFailureLogDependencies {
  return { ...defaultDependencies, ...options.dependencies }
}

export function shutdownFailureLogPath(userDataDir: string): string {
  return join(userDataDir, 'logs', 'shutdown-errors.jsonl')
}

function replaceLoneSurrogates(value: string): string {
  let result = ''
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1)
      if (next >= 0xdc00 && next <= 0xdfff) {
        result += value.slice(index, index + 2)
        index += 1
      } else {
        result += '\ufffd'
      }
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      result += '\ufffd'
    } else {
      result += value[index]
    }
  }
  return result
}

/** 折叠控制字符与换行、替换孤立代理，并按 Unicode 码点截断到 1000 个 */
export function normalizeFailureReason(reason: string): string {
  const wellFormed = replaceLoneSurrogates(String(reason))
  const folded = wellFormed.replace(/\s*[\p{Cc}\u2028\u2029]+\s*/gu, ' ').trim()
  return Array.from(folded).slice(0, SHUTDOWN_FAILURE_REASON_MAX_CODE_POINTS).join('')
}

const originSet = new Set<string>(SHUTDOWN_FAILURE_ORIGINS)
const stageSet = new Set<string>(SHUTDOWN_FAILURE_STAGES)

function isValidEntry(value: unknown): value is ShutdownFailureEntry {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const entry = value as Record<string, unknown>
  if (typeof entry.ts !== 'string' || !Number.isFinite(Date.parse(entry.ts))) return false
  if (typeof entry.origin !== 'string' || !originSet.has(entry.origin)) return false
  if (typeof entry.stage !== 'string' || !stageSet.has(entry.stage)) return false
  if (
    entry.code !== null &&
    typeof entry.code !== 'string' &&
    !(typeof entry.code === 'number' && Number.isFinite(entry.code))
  ) {
    return false
  }
  return typeof entry.reason === 'string'
}

function normalizeEntry(entry: ShutdownFailureEntry): ShutdownFailureEntry {
  if (!originSet.has(entry.origin)) throw new Error(`无效的关机失败来源：${entry.origin}`)
  if (!stageSet.has(entry.stage)) throw new Error(`无效的关机失败阶段：${entry.stage}`)
  const date = new Date(entry.ts)
  if (!Number.isFinite(date.getTime())) throw new Error('关机失败日志时间无效')
  const code =
    typeof entry.code === 'number' && Number.isFinite(entry.code)
      ? entry.code
      : typeof entry.code === 'string'
        ? entry.code
        : null
  return {
    ts: date.toISOString(),
    origin: entry.origin,
    stage: entry.stage,
    code,
    reason: normalizeFailureReason(entry.reason),
  }
}

function parseLine(line: string): ShutdownFailureEntry | null {
  const trimmed = line.trim()
  if (!trimmed) return null
  try {
    const parsed: unknown = JSON.parse(trimmed)
    return isValidEntry(parsed) ? parsed : null
  } catch {
    return null
  }
}

interface ParsedLog {
  entries: ShutdownFailureEntry[]
  invalidLineCount: number
}

function parseContents(raw: string): ParsedLog {
  const entries: ShutdownFailureEntry[] = []
  let invalidLineCount = 0
  for (const line of raw.replace(/^\uFEFF/, '').split('\n')) {
    if (!line.trim()) continue
    const entry = parseLine(line)
    if (entry) {
      entries.push(entry)
    } else {
      invalidLineCount += 1
    }
  }
  return { entries, invalidLineCount }
}

function parseAll(raw: string): ShutdownFailureEntry[] {
  return parseContents(raw).entries
}

function serialize(entries: ShutdownFailureEntry[]): string {
  return entries.length > 0 ? `${entries.map((entry) => JSON.stringify(entry)).join('\n')}\n` : ''
}

function normalizeLimit(limit: number): number {
  return Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : READ_DEFAULT_LIMIT
}

function isNotFound(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as NodeJS.ErrnoException).code === 'ENOENT'
  )
}

async function writeAll(
  handle: ShutdownFailureFileHandle,
  text: string,
): Promise<void> {
  const data = Buffer.from(text, 'utf8')
  let offset = 0
  while (offset < data.length) {
    const { bytesWritten } = await handle.write(data, offset, data.length - offset)
    if (!Number.isInteger(bytesWritten) || bytesWritten <= 0) {
      throw new Error('关机失败日志写入未取得进展')
    }
    offset += bytesWritten
  }
  await handle.sync()
}

async function needsLeadingLineFeed(
  logPath: string,
  dependencies: ShutdownFailureLogDependencies,
): Promise<boolean> {
  try {
    const raw = await dependencies.readFile(logPath, 'utf8')
    return raw.length > 0 && !raw.endsWith('\n')
  } catch (error) {
    if (isNotFound(error)) return false
    throw error
  }
}

/** 丢弃损坏行、超过 30 天或 2000 条的旧记录，通过临时文件同步后原子替换 */
async function rotate(
  logPath: string,
  dependencies: ShutdownFailureLogDependencies,
): Promise<void> {
  let raw: string
  try {
    raw = await dependencies.readFile(logPath, 'utf8')
  } catch (error) {
    if (isNotFound(error)) return
    throw error
  }

  const { entries, invalidLineCount } = parseContents(raw)
  const cutoff = dependencies.now() - SHUTDOWN_FAILURE_MAX_AGE_DAYS * DAY_MS
  const fresh = entries.filter((entry) => Date.parse(entry.ts) >= cutoff)
  const kept =
    fresh.length > SHUTDOWN_FAILURE_MAX_ENTRIES
      ? fresh.slice(fresh.length - SHUTDOWN_FAILURE_MAX_ENTRIES)
      : fresh
  if (invalidLineCount === 0 && kept.length === entries.length) return

  const tempPath = `${logPath}.tmp`
  const handle = await dependencies.open(tempPath, 'w')
  try {
    await writeAll(handle, serialize(kept))
  } finally {
    await handle.close()
  }
  await dependencies.rename(tempPath, logPath)
}

export function appendShutdownFailureLog(
  logPath: string,
  entry: ShutdownFailureEntry,
  options: ShutdownFailureLogOptions = {},
): Promise<void> {
  return enqueue(async () => {
    const dependencies = resolveDependencies(options)
    const normalized = normalizeEntry(entry)
    const line = `${JSON.stringify(normalized)}\n`
    await dependencies.mkdir(dirname(logPath), { recursive: true })
    const prefix = (await needsLeadingLineFeed(logPath, dependencies)) ? '\n' : ''

    const handle = await dependencies.open(logPath, 'a')
    try {
      await writeAll(handle, `${prefix}${line}`)
    } finally {
      await handle.close()
    }

    try {
      await rotate(logPath, dependencies)
    } catch (error) {
      // 新记录已同步到主文件，轮转失败时保留它并回退控制台
      dependencies.consoleError('[xtools] 关机失败日志轮转失败，已保留最新记录：', error)
    }
  })
}

export function readShutdownFailureLog(
  logPath: string,
  limit = READ_DEFAULT_LIMIT,
  options: ShutdownFailureLogOptions = {},
): Promise<ShutdownFailureEntry[]> {
  return enqueue(async () => {
    const dependencies = resolveDependencies(options)
    let raw: string
    try {
      raw = await dependencies.readFile(logPath, 'utf8')
    } catch (error) {
      if (isNotFound(error)) return []
      throw error
    }
    return parseAll(raw).reverse().slice(0, normalizeLimit(limit))
  })
}

/** 打开日志前按同一保留策略裁剪，避免长期没有新失败时继续展示超龄记录 */
export function pruneShutdownFailureLog(
  logPath: string,
  options: ShutdownFailureLogOptions = {},
): Promise<void> {
  return enqueue(async () => {
    await rotate(logPath, resolveDependencies(options))
  })
}

export async function hasShutdownFailureLog(
  logPath: string,
  options: ShutdownFailureLogOptions = {},
): Promise<boolean> {
  return (await readShutdownFailureLog(logPath, 1, options)).length > 0
}
