/**
 * 文件清理页的纯逻辑：异常原因文案、开始按钮启用规则、后缀规范化、目标列表计算。
 * 不依赖 DOM 与 window.xtools，便于单元测试。
 */
import type {
  AbnormalReason,
  CleanupDeleteResult,
  CleanupItemResult,
  CleanupMatchedDir,
  CleanupRootSummary,
  CleanupScanResult,
} from '@shared/cleanup-ipc'
import type { SkipCombo } from '@shared/settings-ipc'
import { formatCount } from '@/lib/format'

// ── 状态文案 ──────────────────────────────────────────────────────

/** 页面上的逐项状态：执行结果状态 + 页面自有的等待态 */
export type UiItemStatus =
  | 'pending'
  | 'scanning'
  | 'deleting'
  | 'done'
  | 'partial'
  | 'failed'
  | 'cancelled'
  | 'skipped'

export const ITEM_STATUS_LABELS: Readonly<Record<UiItemStatus, string>> = {
  pending: '待处理',
  scanning: '扫描中',
  deleting: '删除中',
  done: '已完成',
  partial: '部分完成',
  failed: '失败',
  cancelled: '已取消',
  skipped: '已跳过',
}

export function itemStatusLabel(status: UiItemStatus): string {
  return ITEM_STATUS_LABELS[status]
}

/** 异常原因 → 中文标签 */
export const ABNORMAL_REASON_LABELS: Readonly<Record<AbnormalReason, string>> = {
  symlink: '符号链接',
  'outside-root': '越界路径',
  'system-dir': '系统敏感目录',
  unreadable: '无法读取',
  'size-limit': '体积超限',
  'depth-limit': '深度超限',
  'count-limit': '数量超限',
}

export function abnormalReasonLabel(reason: AbnormalReason): string {
  return ABNORMAL_REASON_LABELS[reason] ?? String(reason)
}

export function abnormalReasonLabels(reasons: readonly AbnormalReason[]): string[] {
  return reasons.map((reason) => abnormalReasonLabel(reason))
}

// ── 路径 ──────────────────────────────────────────────────────────

function trimTrailingSeparators(value: string): string {
  let out = value
  while (out.length > 1 && (out.endsWith('\\') || out.endsWith('/'))) {
    const next = out.slice(0, -1)
    if (/^[A-Za-z]:$/.test(next)) break
    out = next
  }
  return out
}

/** 用于比较与去重的路径键；Windows 下统一分隔符并忽略大小写。 */
export function pathKey(path: string, caseInsensitive = false): string {
  const trimmed = trimTrailingSeparators(path.trim())
  return caseInsensitive ? trimmed.replace(/\//g, '\\').toLowerCase() : trimmed
}

/** 追加路径并去重（保持原有顺序）。 */
export function mergePaths(
  existing: readonly string[],
  incoming: readonly string[],
  caseInsensitive = false,
): string[] {
  const seen = new Set(existing.map((path) => pathKey(path, caseInsensitive)))
  const next = [...existing]

  for (const raw of incoming) {
    const path = raw.trim()
    if (!path) continue
    const key = pathKey(path, caseInsensitive)
    if (seen.has(key)) continue
    seen.add(key)
    next.push(path)
  }

  return next
}

/** 目录名过滤值：去掉首尾空白，空串视为未启用。 */
export function normalizeDirName(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  return trimmed.length > 0 ? trimmed : null
}

/** 目录名过滤集合：去空白、丢弃空值与分隔符，按不区分大小写去重并保留原大小写与顺序。 */
export function normalizeDirNames(names: readonly string[] | null | undefined): string[] {
  if (!Array.isArray(names)) return []
  const seen = new Set<string>()
  const result: string[] = []
  for (const raw of names) {
    const name = normalizeDirName(raw)
    if (!name || /[\\/]/.test(name)) continue
    const key = name.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    result.push(name)
  }
  return result
}

/** 把原始输入解析成目录名集合：支持逗号、顿号、分号与空白分隔，规范化并去重。 */
export function parseDirNames(raw: string): string[] {
  return normalizeDirNames(raw.split(/[\s,，、;；]+/))
}

/** 追加一个目录名；空值、含分隔符或已存在（不区分大小写）时返回原集合。 */
export function addDirName(current: readonly string[], raw: string): string[] {
  const next = normalizeDirNames([...current, raw])
  return next.length === current.length ? [...current] : next
}

/** 移除一个目录名（不区分大小写）。 */
export function removeDirName(current: readonly string[], raw: string): string[] {
  const lower = raw.trim().toLowerCase()
  return current.filter((item) => item.toLowerCase() !== lower)
}

/** 切换目录名的选中状态：已在集合中则移除，否则追加。 */
export function toggleDirName(current: readonly string[], raw: string): string[] {
  const name = normalizeDirName(raw)
  if (!name) return [...current]
  const exists = current.some((item) => item.toLowerCase() === name.toLowerCase())
  return exists ? removeDirName(current, name) : addDirName(current, name)
}

/** 多个目录名的展示文案，例如「node_modules、dist」。 */
export function formatDirNames(names: readonly string[]): string {
  return names.join('、')
}

// ── 常用移除目录名 ────────────────────────────────────────────────

/** 追加常用目录名；无需变更（空值、含分隔符、已存在）时返回 null。 */
export function appendCommonDirName(current: readonly string[], raw: string): string[] | null {
  const name = normalizeDirName(raw)
  if (!name) return null
  if (/[\\/]/.test(name)) return null
  const lower = name.toLowerCase()
  if (current.some((item) => item.toLowerCase() === lower)) return null
  return [...current, name]
}

export function removeCommonDirName(current: readonly string[], raw: string): string[] {
  const lower = raw.trim().toLowerCase()
  return current.filter((item) => item.toLowerCase() !== lower)
}

// ── 跳过后缀 ──────────────────────────────────────────────────────

/** 规范化后缀：小写、去掉前导点；空值或含空白 / 分隔符时返回 null。 */
export function normalizeExtension(raw: string): string | null {
  const ext = raw.trim().toLowerCase().replace(/^\.+/, '')
  if (!ext) return null
  if (/[\s\\/]/.test(ext)) return null
  return ext
}

export interface ExtensionRow {
  ext: string
  /** 扫描得到的文件数；自定义后缀为 null */
  count: number | null
  custom: boolean
}

/** 扫描后缀（按文件数降序）在前，自定义后缀在后。 */
export function buildExtensionRows(
  scopeExtensions: readonly { ext: string; count: number }[],
  customExts: readonly string[],
): ExtensionRow[] {
  const rows: ExtensionRow[] = scopeExtensions.map((item) => ({
    ext: item.ext,
    count: item.count,
    custom: false,
  }))
  const known = new Set(scopeExtensions.map((item) => item.ext))

  for (const ext of customExts) {
    if (known.has(ext)) continue
    known.add(ext)
    rows.push({ ext, count: null, custom: true })
  }

  return rows
}

/** 丢弃当前列表中已不可见的后缀选择。 */
export function pruneSelection(
  selected: Iterable<string>,
  available: ReadonlySet<string>,
): Set<string> {
  const next = new Set<string>()
  for (const ext of selected) {
    if (available.has(ext)) next.add(ext)
  }
  return next
}

/** 补齐自定义后缀：只保留扫描结果里没有的后缀。 */
export function unionCustomExts(
  current: readonly string[],
  incoming: readonly string[],
  known: ReadonlySet<string>,
): string[] {
  const next = [...current]
  const seen = new Set(current)
  for (const ext of incoming) {
    if (known.has(ext) || seen.has(ext)) continue
    seen.add(ext)
    next.push(ext)
  }
  return next
}

/** 生成常用跳过组合；名称为空或没有后缀时返回 null。 */
export function buildSkipCombo(rawName: string, exts: Iterable<string>): SkipCombo | null {
  const name = rawName.trim()
  if (!name) return null
  const list = [
    ...new Set(
      [...exts].map((ext) => normalizeExtension(ext)).filter((ext): ext is string => ext !== null),
    ),
  ]
  if (list.length === 0) return null
  return { name, exts: list }
}

/** 同名组合覆盖，否则追加。 */
export function upsertSkipCombo(combos: readonly SkipCombo[], combo: SkipCombo): SkipCombo[] {
  const index = combos.findIndex((item) => item.name === combo.name)
  if (index === -1) return [...combos, combo]
  const next = [...combos]
  next[index] = combo
  return next
}

export function removeSkipCombo(combos: readonly SkipCombo[], name: string): SkipCombo[] {
  return combos.filter((item) => item.name !== name)
}

// ── 待处理列表 ────────────────────────────────────────────────────

export interface StagedRow {
  path: string
  root: CleanupRootSummary | null
}

/** 把待处理路径与扫描结果对齐（扫描被取消时可能缺少部分路径）。 */
export function buildStagedRows(
  paths: readonly string[],
  scan: CleanupScanResult | null,
  caseInsensitive = false,
): StagedRow[] {
  const roots = new Map<string, CleanupRootSummary>()
  for (const root of scan?.roots ?? []) {
    roots.set(pathKey(root.path, caseInsensitive), root)
  }
  return paths.map((path) => ({
    path,
    root: roots.get(pathKey(path, caseInsensitive)) ?? null,
  }))
}

// ── 匹配目录与异常路径 ────────────────────────────────────────────

export interface MatchRow {
  path: string
  depth: number
  fileCount: number
  totalBytes: number
  isRootItself: boolean
  reasons: AbnormalReason[]
  /** 异常且需要用户处理（根目录本身永不为异常） */
  abnormal: boolean
  excluded: boolean
  acknowledged: boolean
  /** 异常但既未排除也未确认 */
  unresolved: boolean
}

export function buildMatchRows(
  matches: readonly CleanupMatchedDir[],
  excluded: ReadonlySet<string>,
  acknowledged: ReadonlySet<string>,
  caseInsensitive = false,
): MatchRow[] {
  return matches.map((match) => {
    const key = pathKey(match.path, caseInsensitive)
    const isExcluded = excluded.has(key)
    const isAcknowledged = acknowledged.has(key)
    const reasons = match.isRootItself ? [] : match.abnormalReasons
    const abnormal = reasons.length > 0
    return {
      path: match.path,
      depth: match.depth,
      fileCount: match.fileCount,
      totalBytes: match.totalBytes,
      isRootItself: match.isRootItself,
      reasons,
      abnormal,
      excluded: isExcluded,
      acknowledged: isAcknowledged,
      unresolved: abnormal && !isExcluded && !isAcknowledged,
    }
  })
}

export function countUnresolved(rows: readonly MatchRow[]): number {
  return rows.reduce((total, row) => total + (row.unresolved ? 1 : 0), 0)
}

// ── 目标列表 ──────────────────────────────────────────────────────

export interface TargetInput {
  paths: readonly string[]
  /** 目录名过滤集合；空数组表示不过滤，直接处理待处理路径本身 */
  dirNames: readonly string[]
  scan: CleanupScanResult | null
  excluded: ReadonlySet<string>
  caseInsensitive?: boolean
}

/**
 * 实际会被删除的目标：
 * - 未启用目录名过滤：待处理路径本身（仅保留扫描确认存在的路径）；
 * - 启用目录名过滤：所有未被排除的匹配目录（多个名称按并集）。
 */
export function computeTargets(input: TargetInput): string[] {
  const { paths, dirNames, scan, excluded, caseInsensitive = false } = input
  if (!scan) return []

  if (dirNames.length > 0) {
    return scan.matches
      .filter((match) => !excluded.has(pathKey(match.path, caseInsensitive)))
      .map((match) => match.path)
  }

  const roots = new Map(scan.roots.map((root) => [pathKey(root.path, caseInsensitive), root]))
  return paths.filter((path) => roots.get(pathKey(path, caseInsensitive))?.exists === true)
}

export interface ScopeTotals {
  targetCount: number
  fileCount: number
  totalBytes: number
}

/** 目标范围内的文件数与总大小（按目标逐条累加，排除项不计入）。 */
export function computeScopeTotals(
  targets: readonly string[],
  scan: CleanupScanResult | null,
  caseInsensitive = false,
): ScopeTotals {
  const totals: ScopeTotals = { targetCount: targets.length, fileCount: 0, totalBytes: 0 }
  if (!scan) return totals

  const stats = new Map<string, { fileCount: number; totalBytes: number }>()
  for (const root of scan.roots) {
    stats.set(pathKey(root.path, caseInsensitive), root)
  }
  for (const match of scan.matches) {
    stats.set(pathKey(match.path, caseInsensitive), match)
  }

  for (const target of targets) {
    const item = stats.get(pathKey(target, caseInsensitive))
    if (!item) continue
    totals.fileCount += item.fileCount
    totals.totalBytes += item.totalBytes
  }

  return totals
}

/**
 * 路径 → 扫描阶段已知的文件数与字节数，随 `start` 请求传给主进程，
 * 供回收站模式直接引用（无过滤模式来自 roots，过滤模式命中目录为 0）。
 */
export function buildTargetStats(
  targets: readonly string[],
  scan: CleanupScanResult | null,
  caseInsensitive = false,
): { fileCount: number; totalBytes: number }[] {
  const known = new Map<string, { fileCount: number; totalBytes: number }>()
  for (const root of scan?.roots ?? []) {
    known.set(pathKey(root.path, caseInsensitive), {
      fileCount: root.fileCount,
      totalBytes: root.totalBytes,
    })
  }
  for (const match of scan?.matches ?? []) {
    known.set(pathKey(match.path, caseInsensitive), {
      fileCount: match.fileCount,
      totalBytes: match.totalBytes,
    })
  }
  return targets.map((target) => known.get(pathKey(target, caseInsensitive)) ?? { fileCount: 0, totalBytes: 0 })
}

// ── 进度摘要（执行态与退出确认弹窗共用） ──────────────────────────

export interface ProgressSummary {
  /** 全局完成百分比（0–100，按目标项数） */
  percent: number
  /** 已完成的目标数 */
  finishedTargets: number
  totalTargets: number
  /** 已释放字节数（已完成目标的 freedBytes 之和） */
  releasedBytes: number
}

/** 执行态与退出确认弹窗共用的进度摘要文案：`已完成 n / m 项 · p%`。 */
export function describeProgressSummary(summary: ProgressSummary): string {
  return `已完成 ${formatCount(summary.finishedTargets)} / ${formatCount(summary.totalTargets)} 项 · ${summary.percent}%`
}

// ── 开始按钮启用规则 ──────────────────────────────────────────────

export type StartBlockReason =
  | 'running'
  | 'scanning'
  | 'nothing-staged'
  | 'scan-failed'
  | 'scan-canceled'
  | 'no-scan'
  | 'no-match'
  | 'abnormal-unresolved'
  | 'no-target'

export const START_BLOCK_LABELS: Readonly<Record<StartBlockReason, string>> = {
  running: '正在执行',
  scanning: '正在扫描',
  'nothing-staged': '请先拖入或选择路径',
  'scan-failed': '扫描失败，请重新扫描',
  'scan-canceled': '扫描已取消，请重新扫描',
  'no-scan': '尚未完成扫描',
  'no-match': '未找到匹配的目录',
  'abnormal-unresolved': '存在未处理的异常路径',
  'no-target': '没有可删除的目标',
}

export interface StartGateInput extends TargetInput {
  scanning: boolean
  scanError: string | null
  running: boolean
  acknowledged: ReadonlySet<string>
  setAcknowledged: boolean
}

export interface StartGate {
  canStart: boolean
  reason: StartBlockReason | null
  targets: string[]
  /** 未处理的异常行数（含集合级异常） */
  unresolved: number
}

export function evaluateStartGate(input: StartGateInput): StartGate {
  const {
    paths,
    dirNames,
    scan,
    excluded,
    acknowledged,
    setAcknowledged,
    caseInsensitive = false,
    scanning,
    scanError,
    running,
  } = input

  const rows = buildMatchRows(scan?.matches ?? [], excluded, acknowledged, caseInsensitive)
  const setUnresolved = (scan?.setAbnormalReasons.length ?? 0) > 0 && !setAcknowledged
  const unresolved = countUnresolved(rows) + (setUnresolved ? 1 : 0)
  const targets = computeTargets({ paths, dirNames, scan, excluded, caseInsensitive })

  const blocked = (reason: StartBlockReason): StartGate => ({
    canStart: false,
    reason,
    targets,
    unresolved,
  })

  if (running) return blocked('running')
  if (scanning) return blocked('scanning')
  if (paths.length === 0) return blocked('nothing-staged')
  if (scanError) return blocked('scan-failed')
  if (!scan) return blocked('no-scan')
  if (scan.canceled) return blocked('scan-canceled')
  if (dirNames.length > 0 && scan.matches.length === 0) return blocked('no-match')
  if (unresolved > 0) return blocked('abnormal-unresolved')
  if (targets.length === 0) return blocked('no-target')

  return { canStart: true, reason: null, targets, unresolved }
}

// ── 执行结果 ──────────────────────────────────────────────────────

export interface ResultSummary {
  deletedFiles: number
  skippedFiles: number
  failedFiles: number
  freedBytes: number
  /** 可重试的目标路径（失败或部分完成） */
  retryPaths: string[]
}

export function summarizeItems(items: readonly CleanupItemResult[]): ResultSummary {
  const summary: ResultSummary = {
    deletedFiles: 0,
    skippedFiles: 0,
    failedFiles: 0,
    freedBytes: 0,
    retryPaths: [],
  }

  for (const item of items) {
    summary.deletedFiles += item.deletedFiles
    summary.skippedFiles += item.skippedFiles
    summary.failedFiles += item.failedFiles
    summary.freedBytes += item.freedBytes
    if (item.status === 'failed' || item.status === 'partial') summary.retryPaths.push(item.path)
  }

  return summary
}

/** 重试时按路径合并两轮结果：计数跨轮次累加，状态与错误取最新一轮。 */
export function mergeDeleteResults(
  previous: CleanupDeleteResult,
  next: CleanupDeleteResult,
  caseInsensitive = false,
): CleanupDeleteResult {
  const byKey = new Map<string, CleanupItemResult>()
  const order: string[] = []

  for (const item of previous.items) {
    const key = pathKey(item.path, caseInsensitive)
    if (!byKey.has(key)) order.push(key)
    byKey.set(key, item)
  }

  for (const item of next.items) {
    const key = pathKey(item.path, caseInsensitive)
    const old = byKey.get(key)
    if (!old) {
      order.push(key)
      byKey.set(key, item)
      continue
    }
    byKey.set(key, {
      ...item,
      deletedFiles: old.deletedFiles + item.deletedFiles,
      skippedFiles: old.skippedFiles + item.skippedFiles,
      failedFiles: old.failedFiles + item.failedFiles,
      freedBytes: old.freedBytes + item.freedBytes,
    })
  }

  return {
    taskId: next.taskId,
    canceled: next.canceled,
    items: order.map((key) => byKey.get(key) as CleanupItemResult),
    needsElevation: previous.needsElevation || next.needsElevation,
  }
}

/**
 * 回收站模式的汇总：整项移入回收站，文件数与大小取自移入前的统计。
 */
export interface RecycleSummary {
  /** 已成功移入回收站的目标项数 */
  trashedItems: number
  /** 失败（含部分完成）的目标项数 */
  failedItems: number
  /** 已移入回收站的文件总数 */
  trashedFiles: number
  /** 已移入回收站的字节总数 */
  trashedBytes: number
}

export function summarizeRecycleItems(items: readonly CleanupItemResult[]): RecycleSummary {
  const summary: RecycleSummary = {
    trashedItems: 0,
    failedItems: 0,
    trashedFiles: 0,
    trashedBytes: 0,
  }

  for (const item of items) {
    if (item.status === 'done') {
      summary.trashedItems += 1
      summary.trashedFiles += item.deletedFiles
      summary.trashedBytes += item.freedBytes
    } else if (item.status === 'failed' || item.status === 'partial') {
      summary.failedItems += 1
    }
  }

  return summary
}

/** 生成任务 id（用于关联进度事件与取消）。 */
export function createTaskId(): string {
  const random = Math.random().toString(36).slice(2, 10)
  return `cleanup-${Date.now().toString(36)}-${random}`
}
