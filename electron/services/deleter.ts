import { promises as fs } from 'node:fs'
import type { Dirent, Stats } from 'node:fs'
import { basename, extname, join, resolve } from 'node:path'
import type { ItemStatus } from '../shared/cleanup-ipc'

export type { ItemStatus }

const DEFAULT_BATCH_SIZE = 200
const MAX_ERROR_MESSAGES = 20
const IS_WINDOWS = process.platform === 'win32'

export interface DeleteOptions {
  /** 跳过的后缀（小写、不含点）；无后缀的文件永不跳过 */
  skipExts: string[]
  /** 取消标记；在每个文件边界检查 */
  signal?: { canceled: boolean }
  /** 进度回调，每处理一个文件上报一次（节流由调用方负责） */
  onProgress?: (progress: {
    processedFiles: number
    freedBytes: number
    deletedFiles: number
    skippedFiles: number
    failedFiles: number
  }) => void
  /** 每处理多少个文件让出一次事件循环，默认 200 */
  batchSize?: number
  /** 测试用钩子：在删除单个文件前调用，抛出异常视为该文件删除失败 */
  hooks?: { beforeFile?: (path: string) => Promise<void> | void }
}

export interface ItemResult {
  path: string
  status: ItemStatus
  deletedFiles: number
  skippedFiles: number
  failedFiles: number
  freedBytes: number
  /** 最多保留前 20 条错误信息 */
  errors: string[]
}

interface Context {
  options: DeleteOptions
  skip: Set<string>
  batchSize: number
  operations: number
  canceled: boolean
  result: ItemResult
}

interface Frame {
  dir: string
  entries: Dirent[] | null
  index: number
}

function codeOf(error: unknown): string | undefined {
  return (error as NodeJS.ErrnoException | undefined)?.code
}

/** 统一的错误文案：`<CODE> <路径>: <原因>`，便于上层识别权限类失败 */
export function describeFsError(error: unknown, path: string): string {
  const code = codeOf(error)
  const message = error instanceof Error ? error.message : String(error)
  return code ? `${code} ${path}: ${message}` : `${path}: ${message}`
}

/** Windows 超长路径：补 `\\?\`（UNC 用 `\\?\UNC\`）前缀 */
function toFsPath(path: string): string {
  if (!IS_WINDOWS) return path
  if (path.startsWith('\\\\?\\')) return path
  const unified = path.replace(/\//g, '\\')
  if (unified.startsWith('\\\\')) return `\\\\?\\UNC\\${unified.slice(2)}`
  return `\\\\?\\${unified}`
}

function normalizeTarget(target: string): string {
  return target.startsWith('\\\\?\\') ? target : resolve(target)
}

function buildSkipSet(skipExts: string[]): Set<string> {
  const set = new Set<string>()
  for (const ext of skipExts) {
    if (typeof ext !== 'string') continue
    const normalized = ext.trim().toLowerCase().replace(/^\./, '')
    if (normalized.length > 0) set.add(normalized)
  }
  return set
}

function normalizeBatchSize(batchSize: number | undefined): number {
  return typeof batchSize === 'number' && Number.isFinite(batchSize) && batchSize > 0
    ? Math.floor(batchSize)
    : DEFAULT_BATCH_SIZE
}

function isSkipped(context: Context, name: string): boolean {
  const ext = extname(name).toLowerCase()
  if (ext.length < 2) return false
  return context.skip.has(ext.slice(1))
}

function isCanceled(context: Context): boolean {
  if (context.canceled) return true
  if (context.options.signal?.canceled) {
    context.canceled = true
    return true
  }
  return false
}

function pushError(context: Context, path: string, error: unknown): void {
  if (context.result.errors.length >= MAX_ERROR_MESSAGES) return
  context.result.errors.push(describeFsError(error, path))
}

function emitProgress(context: Context): void {
  const onProgress = context.options.onProgress
  if (!onProgress) return
  const { deletedFiles, skippedFiles, failedFiles, freedBytes } = context.result
  onProgress({
    processedFiles: deletedFiles + skippedFiles + failedFiles,
    freedBytes,
    deletedFiles,
    skippedFiles,
    failedFiles,
  })
}

async function yieldIfNeeded(context: Context): Promise<void> {
  context.operations += 1
  if (context.operations < context.batchSize) return
  context.operations = 0
  await new Promise<void>((done) => setImmediate(done))
}

/** EPERM / EACCES 时清一次只读属性后重试 */
async function withChmodRetry(path: string, operation: () => Promise<void>): Promise<void> {
  try {
    await operation()
  } catch (error) {
    const code = codeOf(error)
    if (code !== 'EPERM' && code !== 'EACCES') throw error
    try {
      await fs.chmod(toFsPath(path), 0o666)
    } catch {
      // 清属性失败时保留原始错误
    }
    await operation()
  }
}

function unlinkWithRetry(path: string): Promise<void> {
  return withChmodRetry(path, () => fs.unlink(toFsPath(path)))
}

function rmdirWithRetry(path: string): Promise<void> {
  return withChmodRetry(path, () => fs.rmdir(toFsPath(path)))
}

/** 链接只删除自身；Windows 的目录符号链接与 junction 需要用 rmdir */
async function removeLink(path: string): Promise<void> {
  try {
    await unlinkWithRetry(path)
    return
  } catch (error) {
    const code = codeOf(error)
    if (code !== 'EPERM' && code !== 'EACCES' && code !== 'ENOTDIR' && code !== 'EISDIR') throw error
  }
  await rmdirWithRetry(path)
}

async function linkSize(path: string): Promise<number> {
  try {
    return (await fs.lstat(toFsPath(path))).size
  } catch {
    return 0
  }
}

async function removeFileEntry(
  context: Context,
  path: string,
  size: number,
  isLink: boolean,
): Promise<void> {
  if (isSkipped(context, basename(path))) {
    context.result.skippedFiles += 1
  } else {
    let hookFailed = false
    let hookError: unknown = null
    const beforeFile = context.options.hooks?.beforeFile
    if (beforeFile) {
      try {
        await beforeFile(path)
      } catch (error) {
        hookFailed = true
        hookError = error
      }
    }

    if (hookFailed) {
      context.result.failedFiles += 1
      pushError(context, path, hookError)
    } else if (isCanceled(context)) {
      // 取消在文件边界生效：该文件不处理
    } else {
      try {
        if (isLink) await removeLink(path)
        else await unlinkWithRetry(path)
        context.result.deletedFiles += 1
        context.result.freedBytes += size
      } catch (error) {
        context.result.failedFiles += 1
        pushError(context, path, error)
      }
    }
  }
  emitProgress(context)
  await yieldIfNeeded(context)
}

async function removeEmptyDirectory(context: Context, dir: string): Promise<void> {
  try {
    await rmdirWithRetry(dir)
  } catch (error) {
    const code = codeOf(error)
    // ENOENT：已被并发删除；ENOTEMPTY：仍含跳过或失败的文件，目录保留
    if (code !== 'ENOENT' && code !== 'ENOTEMPTY' && code !== 'EEXIST') {
      pushError(context, dir, error)
    }
  }
  await yieldIfNeeded(context)
}

/** 深度优先、后序删除：先处理子项，目录为空时才 rmdir */
async function removeDirectory(context: Context, root: string): Promise<void> {
  const stack: Frame[] = [{ dir: root, entries: null, index: 0 }]

  while (stack.length > 0) {
    if (isCanceled(context)) break
    const frame = stack[stack.length - 1] as Frame

    if (frame.entries === null) {
      try {
        frame.entries = await fs.readdir(toFsPath(frame.dir), { withFileTypes: true })
      } catch (error) {
        if (codeOf(error) !== 'ENOENT') pushError(context, frame.dir, error)
        stack.pop()
      }
      continue
    }

    if (frame.index < frame.entries.length) {
      const entry = frame.entries[frame.index] as Dirent
      frame.index += 1
      const full = join(frame.dir, entry.name)

      // 链接：只删除自身，不跟随、不读取目标
      if (entry.isSymbolicLink()) {
        await removeFileEntry(context, full, await linkSize(full), true)
        continue
      }
      if (entry.isDirectory()) {
        stack.push({ dir: full, entries: null, index: 0 })
        continue
      }

      let stats: Stats
      try {
        stats = await fs.lstat(toFsPath(full))
      } catch (error) {
        if (codeOf(error) !== 'ENOENT') pushError(context, full, error)
        continue
      }
      if (stats.isDirectory()) {
        stack.push({ dir: full, entries: null, index: 0 })
        continue
      }
      await removeFileEntry(context, full, stats.isSymbolicLink() ? 0 : stats.size, stats.isSymbolicLink())
      continue
    }

    stack.pop()
    if (isCanceled(context)) break
    await removeEmptyDirectory(context, frame.dir)
  }
}

async function removeTarget(context: Context, path: string): Promise<void> {
  let stats: Stats
  try {
    stats = await fs.lstat(toFsPath(path))
  } catch (error) {
    if (codeOf(error) !== 'ENOENT') throw error
    // lstat 报告不存在：可能已被并发删除，也可能是无法解析的链接；按链接再试一次
    try {
      await removeLink(path)
    } catch (retryError) {
      if (codeOf(retryError) === 'ENOENT') return
      throw retryError
    }
    context.result.deletedFiles += 1
    emitProgress(context)
    return
  }

  if (stats.isDirectory()) {
    await removeDirectory(context, path)
    return
  }
  await removeFileEntry(context, path, stats.size, stats.isSymbolicLink())
}

function resolveStatus(context: Context): ItemStatus {
  const { deletedFiles, skippedFiles, errors } = context.result
  if (context.canceled) return 'cancelled'
  if (errors.length > 0) return deletedFiles > 0 ? 'partial' : 'failed'
  if (deletedFiles === 0 && skippedFiles > 0) return 'skipped'
  return 'done'
}

/**
 * 永久删除单个目标（文件、目录或链接）。
 *
 * - 递归深度优先：文件用 unlink，目录在子项处理完后用 rmdir；仍含被跳过或失败文件的目录保留。
 * - 符号链接与 junction 只删除链接本身，绝不跟随。
 * - 命中 `skipExts` 的文件不删除并计入 `skippedFiles`；无后缀文件永不跳过。
 * - 只读文件（EPERM / EACCES）自动清一次只读属性后重试。
 * - 路径已不存在时返回 `done` 且计数为 0（幂等，便于"重试失败项"）。
 * - 单个文件失败不会中断整项执行，错误最多保留前 20 条。
 */
export async function deleteTarget(target: string, options: DeleteOptions): Promise<ItemResult> {
  const context: Context = {
    options,
    skip: buildSkipSet(options.skipExts ?? []),
    batchSize: normalizeBatchSize(options.batchSize),
    operations: 0,
    canceled: false,
    result: {
      path: target,
      status: 'done',
      deletedFiles: 0,
      skippedFiles: 0,
      failedFiles: 0,
      freedBytes: 0,
      errors: [],
    },
  }

  try {
    await removeTarget(context, normalizeTarget(target))
  } catch (error) {
    pushError(context, target, error)
  }

  context.result.status = resolveStatus(context)
  return context.result
}
