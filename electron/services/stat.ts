import { promises as fs } from 'node:fs'
import type { Dirent, Stats } from 'node:fs'
import { join, resolve } from 'node:path'
import type { CleanupTargetStat } from '../shared/cleanup-ipc'

const IS_WINDOWS = process.platform === 'win32'
/** 并发 lstat 上限：避免一次发起过多 IO；网络盘上可调低 */
const STAT_CONCURRENCY = 64
/** 每处理多少个文件让出一次事件循环 */
const YIELD_BATCH = 500

export interface TargetStat extends CleanupTargetStat {
  path: string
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

async function lstatSize(path: string): Promise<number> {
  try {
    return (await fs.lstat(toFsPath(path))).size
  } catch {
    return 0
  }
}

async function yieldToLoop(): Promise<void> {
  await new Promise<void>((done) => setImmediate(done))
}

interface Frame {
  dir: string
  entries: Dirent[] | null
  index: number
}

/**
 * 统计目标下的文件数与字节数（供回收站模式写审计与结果区）。
 *
 * - 不跟随符号链接与 Windows 目录联接：链接按叶子节点统计，大小取链接本身。
 * - `skipExts` 只对永久删除有意义；回收站模式不应用跳过规则，传空数组即可。
 * - 读取失败的目录或文件按 0 计，不阻塞。
 * - 文件 size 用并发 lstat 获取（每批最多 STAT_CONCURRENCY 个）。
 * - 路径不存在时返回 0。
 */
export async function statTarget(target: string, skipExts: string[] = []): Promise<TargetStat> {
  const result: TargetStat = { path: target, fileCount: 0, totalBytes: 0 }
  const root = normalizeTarget(target)

  let stats: Stats
  try {
    stats = await fs.lstat(toFsPath(root))
  } catch {
    return result
  }

  // 文件或链接：只统计自身，不跟随
  if (!stats.isDirectory() || stats.isSymbolicLink()) {
    result.fileCount = 1
    result.totalBytes = stats.size
    return result
  }

  const skip = new Set(
    skipExts
      .map((ext) => ext.trim().toLowerCase().replace(/^\./, ''))
      .filter((ext) => ext.length > 0),
  )
  const isSkipped = (name: string): boolean => {
    const dot = name.lastIndexOf('.')
    if (dot <= 0) return false
    return skip.has(name.slice(dot + 1).toLowerCase())
  }

  const stack: Frame[] = [{ dir: root, entries: null, index: 0 }]
  /** 待 lstat 的文件队列 */
  const queue: { path: string; name: string }[] = []

  const flushQueue = async (): Promise<void> => {
    while (queue.length > 0) {
      const batch = queue.splice(0, STAT_CONCURRENCY)
      const sizes = await Promise.all(batch.map((item) => lstatSize(item.path)))
      for (let i = 0; i < batch.length; i += 1) {
        if (isSkipped(batch[i].name)) continue
        result.fileCount += 1
        result.totalBytes += sizes[i] as number
      }
      await yieldToLoop()
    }
  }

  while (stack.length > 0) {
    const frame = stack[stack.length - 1] as Frame

    if (frame.entries === null) {
      try {
        frame.entries = await fs.readdir(toFsPath(frame.dir), { withFileTypes: true })
      } catch {
        stack.pop()
        continue
      }
      continue
    }

    if (frame.index < frame.entries.length) {
      const entry = frame.entries[frame.index] as Dirent
      frame.index += 1
      const full = join(frame.dir, entry.name)

      if (entry.isDirectory() && !entry.isSymbolicLink()) {
        stack.push({ dir: full, entries: null, index: 0 })
        continue
      }
      // 文件、符号链接、类型未知：都按文件统计（不跟随）
      queue.push({ path: full, name: entry.name })
      if (queue.length >= YIELD_BATCH) await flushQueue()
      continue
    }

    stack.pop()
  }

  await flushQueue()
  return result
}

/** 便捷：批量统计多个目标。 */
export async function statTargets(targets: string[]): Promise<TargetStat[]> {
  const out: TargetStat[] = []
  for (const target of targets) {
    out.push(await statTarget(target))
  }
  return out
}
