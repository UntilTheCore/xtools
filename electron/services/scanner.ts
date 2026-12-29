import { promises as fs } from 'node:fs'
import type { Dirent, Stats } from 'node:fs'
import { basename, extname, join, resolve, sep } from 'node:path'
import type { AbnormalReason } from '../shared/cleanup-ipc'

export type { AbnormalReason }

const PROGRESS_INTERVAL_MS = 100
const IS_WINDOWS = process.platform === 'win32'
/** Windows 路径比较不区分大小写 */
const CASE_INSENSITIVE = IS_WINDOWS

export interface ScanOptions {
  /** 目录名过滤（不区分大小写）；空或未传表示直接统计根路径 */
  dirName?: string | null
  /**
   * 目录名过滤集合（不区分大小写，按并集匹配）；优先于 `dirName`。
   * 空数组或未传时回退到 `dirName`；两者都为空表示直接统计根路径。
   */
  dirNames?: string[]
  /**
   * 搜索匹配目录时跳过的目录名（不区分大小写）。
   * 仅在设置了目录名过滤时生效：不会进入这些目录查找；目录本身命中过滤名称时仍按匹配处理。
   */
  excludeDirNames?: string[]
  /**
   * 关闭深度扫描：仅在设置了目录名过滤时生效，只匹配根路径的直接子目录。
   * 命中目录始终作为终止节点，不会进入其内部。
   */
  shallow?: boolean
  /** 匹配数量阈值（settings.abnormalMaxCount） */
  maxCount: number
  /** 单个目录体积阈值；命中目录不预扫内容时不会触发体积异常 */
  maxSizeBytes: number
  /** 目录深度阈值（settings.abnormalMaxDepth） */
  maxDepth: number
  /** 平台系统敏感目录；未传时使用当前平台的默认值 */
  systemDirs?: string[]
  /** 是否统计可跳过的后缀；未传视为 true */
  collectExtensions?: boolean
  /** 取消标记；在每个目录边界检查 */
  signal?: { canceled: boolean }
  /** 进度回调，约 100ms 节流；扫描结束时补报最终值 */
  onProgress?: (scannedDirs: number, matched: number) => void
}

export interface RootSummary {
  path: string
  type: 'file' | 'directory'
  exists: boolean
  fileCount: number
  dirCount: number
  totalBytes: number
  error?: string
}

export interface MatchedDir {
  path: string
  depth: number
  fileCount: number
  totalBytes: number
  isSymlink: boolean
  isRootItself: boolean
  abnormalReasons: AbnormalReason[]
}

export interface ScopeSummary {
  fileCount: number
  dirCount: number
  totalBytes: number
  extensions: { ext: string; count: number }[]
}

export interface ScanOutcome {
  roots: RootSummary[]
  matches: MatchedDir[]
  setAbnormalReasons: AbnormalReason[]
  scope: ScopeSummary
}

interface Counts {
  fileCount: number
  dirCount: number
  totalBytes: number
}

interface WalkTask {
  dir: string
  depth: number
}

interface EntryInfo {
  isLink: boolean
  isDir: boolean
  size: number
  error?: string
}

function emptyCounts(): Counts {
  return { fileCount: 0, dirCount: 0, totalBytes: 0 }
}

/** 当前平台的系统敏感目录 */
export function defaultSystemDirs(platform: NodeJS.Platform = process.platform): string[] {
  if (platform === 'win32') {
    return ['C:\\Windows', 'C:\\Program Files', 'C:\\Program Files (x86)', 'C:\\ProgramData']
  }
  if (platform === 'darwin') {
    return ['/System', '/usr', '/Library', '/Applications']
  }
  return []
}

function codeOf(error: unknown): string | undefined {
  return (error as NodeJS.ErrnoException | undefined)?.code
}

function describeError(error: unknown, path: string): string {
  const code = codeOf(error)
  const message = error instanceof Error ? error.message : String(error)
  return code ? `${code} ${path}: ${message}` : `${path}: ${message}`
}

/** Windows 下统一分隔符、去掉尾部分隔符，并在需要时转小写，用于路径包含判断 */
function normalizeForCompare(value: string): string {
  const unified = IS_WINDOWS ? value.replace(/\//g, '\\') : value
  let out = unified
  while (out.length > 1 && (out.endsWith('\\') || out.endsWith('/'))) {
    const next = out.slice(0, -1)
    if (/^[A-Za-z]:$/.test(next)) break
    out = next
  }
  return CASE_INSENSITIVE ? out.toLowerCase() : out
}

function isInside(parent: string, child: string): boolean {
  if (parent === child) return true
  const prefix = parent.endsWith(sep) ? parent : parent + sep
  return child.startsWith(prefix)
}

/** Windows 超长路径：补 `\\?\`（UNC 用 `\\?\UNC\`）前缀 */
function toFsPath(path: string): string {
  if (!IS_WINDOWS) return path
  if (path.startsWith('\\\\?\\')) return path
  const unified = path.replace(/\//g, '\\')
  if (unified.startsWith('\\\\')) return `\\\\?\\UNC\\${unified.slice(2)}`
  return `\\\\?\\${unified}`
}

function normalizeRoot(raw: string): string {
  return raw.startsWith('\\\\?\\') ? raw : resolve(raw)
}

function normalizeDirNames(
  names: readonly string[] | null | undefined,
  fallback: string | null | undefined,
): string[] {
  const source =
    Array.isArray(names) && names.length > 0
      ? names
      : typeof fallback === 'string' && fallback.trim().length > 0
        ? [fallback]
        : []
  const seen = new Set<string>()
  const result: string[] = []
  for (const raw of source) {
    if (typeof raw !== 'string') continue
    const name = raw.trim()
    if (name.length === 0) continue
    const key = name.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    result.push(name)
  }
  return result
}

async function realpathSafe(path: string): Promise<string> {
  try {
    return await fs.realpath(toFsPath(path))
  } catch {
    return path
  }
}

async function lstatOrNull(path: string): Promise<Stats | null> {
  try {
    return await fs.lstat(toFsPath(path))
  } catch {
    return null
  }
}

/** 仅用于链接本身的大小；读取失败按 0 计，不视为异常 */
async function linkSize(path: string): Promise<number> {
  const stats = await lstatOrNull(path)
  return stats ? stats.size : 0
}

/**
 * 判定目录项类型并取大小。
 * 优先使用 Dirent（不触发任何跟随行为），仅在类型未知时回退到 lstat。
 */
async function inspect(path: string, entry: Dirent): Promise<EntryInfo> {
  if (entry.isSymbolicLink()) {
    return { isLink: true, isDir: false, size: await linkSize(path) }
  }
  if (entry.isDirectory()) {
    return { isLink: false, isDir: true, size: 0 }
  }
  if (entry.isFile()) {
    try {
      const stats = await fs.lstat(toFsPath(path))
      return { isLink: false, isDir: false, size: stats.size }
    } catch (error) {
      if (codeOf(error) === 'ENOENT') return { isLink: false, isDir: false, size: 0 }
      return { isLink: false, isDir: false, size: 0, error: describeError(error, path) }
    }
  }
  const stats = await lstatOrNull(path)
  if (!stats) return { isLink: false, isDir: false, size: 0, error: `无法读取 ${path}` }
  return {
    isLink: stats.isSymbolicLink(),
    isDir: stats.isDirectory(),
    size: stats.isSymbolicLink() || stats.isDirectory() ? 0 : stats.size,
  }
}

function recordExtension(map: Map<string, number>, name: string): void {
  const ext = extname(name).toLowerCase()
  if (ext.length < 2) return
  const key = ext.slice(1)
  map.set(key, (map.get(key) ?? 0) + 1)
}

function createProgress(onProgress?: (scannedDirs: number, matched: number) => void) {
  let lastEmit = 0
  let lastDirs = -1
  let lastMatched = -1
  return {
    emit(scannedDirs: number, matched: number): void {
      if (!onProgress) return
      const now = Date.now()
      if (now - lastEmit < PROGRESS_INTERVAL_MS) return
      lastEmit = now
      lastDirs = scannedDirs
      lastMatched = matched
      onProgress(scannedDirs, matched)
    },
    flush(scannedDirs: number, matched: number): void {
      if (!onProgress) return
      if (scannedDirs === lastDirs && matched === lastMatched) return
      lastEmit = Date.now()
      lastDirs = scannedDirs
      lastMatched = matched
      onProgress(scannedDirs, matched)
    },
  }
}

/**
 * 扫描待处理路径。
 *
 * - 全程不跟随符号链接与 Windows 目录联接：链接按叶子节点统计，不递归、不计入后缀。
 * - 设置目录名过滤时查找所有名称匹配（不区分大小写，多个名称按并集）的目录，包含根目录本身；
 *   命中目录作为终止节点，不进入其内部继续搜索，也不预统计其文件数、大小或后缀。
 * - `excludeDirNames` 仅在搜索匹配目录时剪枝：不进入这些目录；目录本身命中过滤名称
 *   时仍按匹配处理（匹配优先）。未设置目录名过滤时排除不生效。
 * - `shallow` 仅在设置目录名过滤时生效：只在根路径的直接子项中匹配。
 * - 取消在目录边界生效，返回已收集到的部分结果。
 */
export async function scanPaths(paths: string[], options: ScanOptions): Promise<ScanOutcome> {
  const dirNames = normalizeDirNames(options.dirNames, options.dirName)
  const matchNames = new Set(dirNames.map((name) => name.toLowerCase()))
  const collectExtensions = options.collectExtensions !== false
  const systemDirs = (options.systemDirs ?? defaultSystemDirs()).map(normalizeForCompare)
  const progress = createProgress(options.onProgress)
  const excludeNames =
    matchNames.size === 0
      ? new Set<string>()
      : new Set(
          (options.excludeDirNames ?? [])
            .map((name) => name.trim().toLowerCase())
            .filter((name) => name.length > 0),
        )
  const shallow = options.shallow === true && matchNames.size > 0

  const roots: RootSummary[] = []
  const matches: MatchedDir[] = []
  const scopeCounts = emptyCounts()
  const scopeExtensions = new Map<string, number>()
  const baseReasons = new Map<MatchedDir, AbnormalReason[]>()
  let scannedDirs = 0
  let canceled = false

  const isNameMatch = (name: string): boolean => matchNames.has(name.toLowerCase())

  const addMatch = async (
    path: string,
    depth: number,
    isSymlink: boolean,
    isRootItself: boolean,
    rootReal: string,
  ): Promise<MatchedDir> => {
    const match: MatchedDir = {
      path,
      depth,
      fileCount: 0,
      totalBytes: 0,
      isSymlink,
      isRootItself,
      abnormalReasons: [],
    }
    if (!isRootItself) {
      const reasons: AbnormalReason[] = []
      if (isSymlink) reasons.push('symlink')
      const real = await realpathSafe(path)
      if (!isInside(normalizeForCompare(rootReal), normalizeForCompare(real))) {
        reasons.push('outside-root')
      }
      const candidates = [normalizeForCompare(real), normalizeForCompare(path)]
      if (systemDirs.some((dir) => candidates.some((candidate) => isInside(dir, candidate)))) {
        reasons.push('system-dir')
      }
      baseReasons.set(match, reasons)
    }
    matches.push(match)
    return match
  }

  for (const raw of paths) {
    if (canceled || options.signal?.canceled) {
      canceled = true
      break
    }
    const rootPath = normalizeRoot(raw)
    let stats: Stats
    try {
      stats = await fs.lstat(toFsPath(rootPath))
    } catch (error) {
      const code = codeOf(error)
      const exists = code !== 'ENOENT' && code !== 'ENOTDIR'
      roots.push({
        path: rootPath,
        type: 'file',
        exists,
        fileCount: 0,
        dirCount: 0,
        totalBytes: 0,
        error: exists ? describeError(error, rootPath) : '路径不存在',
      })
      progress.emit(scannedDirs, matches.length)
      continue
    }

    const rootCounts = emptyCounts()
    /** 未启用目录名过滤时，根路径本身即删除范围 */
    const rootIsScope = matchNames.size === 0

    if (!stats.isDirectory()) {
      // 文件或链接：只统计自身，不跟随
      const size = stats.size
      rootCounts.fileCount += 1
      rootCounts.totalBytes += size
      if (rootIsScope) {
        scopeCounts.fileCount += 1
        scopeCounts.totalBytes += size
        if (!stats.isSymbolicLink() && collectExtensions) {
          recordExtension(scopeExtensions, basename(rootPath))
        }
      }
      if (stats.isSymbolicLink() && isNameMatch(basename(rootPath))) {
        await addMatch(rootPath, 0, true, true, rootPath)
      }
      roots.push({ path: rootPath, type: 'file', exists: true, ...rootCounts })
      progress.emit(scannedDirs, matches.length)
      continue
    }

    const rootReal = await realpathSafe(rootPath)
    if (isNameMatch(basename(rootPath))) {
      await addMatch(rootPath, 0, false, true, rootReal)
      roots.push({ path: rootPath, type: 'directory', exists: true, ...rootCounts })
      progress.emit(scannedDirs, matches.length)
      continue
    }

    const stack: WalkTask[] = [{ dir: rootPath, depth: 0 }]
    let firstError: string | undefined

    while (stack.length > 0) {
      if (options.signal?.canceled) {
        canceled = true
        break
      }
      const task = stack.pop() as WalkTask
      scannedDirs += 1
      rootCounts.dirCount += 1
      if (rootIsScope) scopeCounts.dirCount += 1

      let entries: Dirent[]
      try {
        entries = await fs.readdir(toFsPath(task.dir), { withFileTypes: true })
      } catch (error) {
        const message = describeError(error, task.dir)
        if (!firstError) firstError = message
        continue
      }
      progress.emit(scannedDirs, matches.length)

      for (const entry of entries) {
        const full = join(task.dir, entry.name)
        const info = await inspect(full, entry)
        if (info.error) {
          if (!firstError) firstError = info.error
        }

        if (info.isLink) {
          if (isNameMatch(entry.name)) {
            await addMatch(full, task.depth + 1, true, false, rootReal)
            continue
          }
          rootCounts.fileCount += 1
          rootCounts.totalBytes += info.size
          if (rootIsScope) {
            scopeCounts.fileCount += 1
            scopeCounts.totalBytes += info.size
          }
          continue
        }

        if (info.isDir) {
          if (isNameMatch(entry.name)) {
            await addMatch(full, task.depth + 1, false, false, rootReal)
            continue
          }
          if (shallow || excludeNames.has(entry.name.toLowerCase())) continue
          stack.push({ dir: full, depth: task.depth + 1 })
          continue
        }

        rootCounts.fileCount += 1
        rootCounts.totalBytes += info.size
        if (rootIsScope) {
          scopeCounts.fileCount += 1
          scopeCounts.totalBytes += info.size
          if (collectExtensions) recordExtension(scopeExtensions, entry.name)
        }
      }
    }

    roots.push({
      path: rootPath,
      type: 'directory',
      exists: true,
      ...rootCounts,
      ...(firstError ? { error: firstError } : {}),
    })

    if (canceled) break
  }

  for (const match of matches) {
    if (match.isRootItself) continue
    const reasons = [...(baseReasons.get(match) ?? [])]
    if (match.totalBytes > options.maxSizeBytes) reasons.push('size-limit')
    if (match.depth > options.maxDepth) reasons.push('depth-limit')
    match.abnormalReasons = reasons
  }

  progress.flush(scannedDirs, matches.length)

  return {
    roots,
    matches,
    setAbnormalReasons: matches.length > options.maxCount ? ['count-limit'] : [],
    scope: {
      fileCount: scopeCounts.fileCount,
      dirCount: scopeCounts.dirCount,
      totalBytes: scopeCounts.totalBytes,
      extensions: collectExtensions
        ? [...scopeExtensions.entries()]
            .map(([ext, count]) => ({ ext, count }))
            .sort((a, b) => b.count - a.count || (a.ext < b.ext ? -1 : a.ext > b.ext ? 1 : 0))
        : [],
    },
  }
}
