/**
 * 文件清理 IPC 契约（主进程与渲染进程共用）。
 *
 * 交互模型：
 * 1. 渲染进程生成 taskId 并调用 `scan`（invoke），同时订阅 `progress` 事件；
 *    扫描期间可调用 `cancelScan`；`scan` 最终 resolve 返回完整结果。
 * 2. 渲染进程生成 taskId 并调用 `start`（invoke），同时订阅 `progress` 事件；
 *    执行期间可调用 `cancel`；`start` 最终 resolve 返回每个目标的执行结果。
 * 3. `progress` 是主进程 → 渲染进程的单向事件流，约 100ms 节流，taskId 用于过滤。
 * 4. 删除进行中退出应用时，主进程通过 `openQuitConfirm` 请求渲染进程弹窗确认，
 *    渲染进程以 `confirmQuit` 回复；主进程在删除收尾后放行退出。
 */

/** 通道名（保持不变） */
export const CLEANUP_CHANNELS = {
  /** 扫描待处理路径（长任务，进度经 progress 事件回报） */
  scan: 'xtools:cleanup:scan',
  /** 取消扫描 */
  cancelScan: 'xtools:cleanup:cancelScan',
  /** 开始执行删除 */
  start: 'xtools:cleanup:start',
  /** 取消执行 */
  cancel: 'xtools:cleanup:cancel',
  /** 主进程 → 渲染进程：扫描 / 删除进度事件 */
  progress: 'xtools:cleanup:progress',
  /** 主进程 → 渲染进程：删除进行中请求退出确认 */
  openQuitConfirm: 'xtools:cleanup:openQuitConfirm',
  /** 渲染进程 → 主进程：退出确认结果 */
  confirmQuit: 'xtools:cleanup:confirmQuit',
} as const

export type CleanupChannel = (typeof CLEANUP_CHANNELS)[keyof typeof CLEANUP_CHANNELS]

/**
 * 异常路径原因。
 *
 * - `symlink` 匹配项本身是符号链接或 Windows 目录联接（junction）
 * - `outside-root` 规范化（realpath）后的路径不在根目录下
 * - `system-dir` 路径位于系统敏感目录内
 * - `unreadable` 无权限读取或无法统计大小
 * - `size-limit` 单个目录体积超过阈值（保留；命中目录不预扫内容时不会产生）
 * - `depth-limit` 目录深度超过阈值
 * - `count-limit` **仅出现在 `setAbnormalReasons`**：匹配数量超过阈值
 */
export type AbnormalReason =
  | 'symlink'
  | 'outside-root'
  | 'system-dir'
  | 'unreadable'
  | 'size-limit'
  | 'depth-limit'
  | 'count-limit'

/**
 * 单个目标的执行状态。
 *
 * - `done` 未出现任何失败（可能同时含有被跳过的文件）
 * - `partial` 有文件失败，但也有文件被成功删除
 * - `failed` 没有任何文件被删除且存在错误
 * - `cancelled` 在文件边界被取消（已删除内容不回滚）
 * - `skipped` 没有任何文件被删除，因为全部命中跳过后缀
 */
export type ItemStatus = 'done' | 'partial' | 'failed' | 'cancelled' | 'skipped'

/** 待处理路径（拖入或选择的原始路径）的统计 */
export interface CleanupRootSummary {
  /** 规范化后的绝对路径 */
  path: string
  /** 目录或文件；路径本身是符号链接时按 `file` 处理（不跟随） */
  type: 'file' | 'directory'
  /** 路径是否存在 */
  exists: boolean
  /** 文件数（含不跟随的链接本身，不含目录） */
  fileCount: number
  /** 目录数（含根目录本身） */
  dirCount: number
  /** 字节数（仅文件） */
  totalBytes: number
  /** 读取失败或路径不存在时的说明 */
  error?: string
}

/** 启用目录名过滤时命中的一条匹配目录 */
export interface CleanupMatchedDir {
  /** 匹配目录的绝对路径 */
  path: string
  /** 相对根目录的层级，根目录本身为 0 */
  depth: number
  /** 目录内文件数（不跟随链接；匹配项本身是链接时为 0） */
  fileCount: number
  /** 目录内文件字节数（命中目录不预扫内容，因此当前恒为 0） */
  totalBytes: number
  /** 匹配项本身是符号链接或 junction */
  isSymlink: boolean
  /** 匹配项就是被拖入的根目录本身（永不判定为异常） */
  isRootItself: boolean
  /** 异常原因；空数组表示正常。根目录本身恒为空数组 */
  abnormalReasons: AbnormalReason[]
}

/** 扫描期间实际统计到的内容；设置目录名过滤时不含待删目录内部 */
export interface CleanupScopeSummary {
  fileCount: number
  dirCount: number
  totalBytes: number
  /**
   * 可跳过的后缀统计（仅文件）。
   * - 小写、不含前导点
   * - 按文件数降序、后缀字母升序
   * - 无后缀的文件（含 `.gitignore` 这类点开头文件）不会出现在列表中
   * - 符号链接不计入后缀统计（不跟随，无法判断其指向文件还是目录）
   * - 请求中 `collectExtensions` 为 false 时不统计，恒为空数组
   */
  extensions: { ext: string; count: number }[]
}

/** `scan` 请求 */
export interface CleanupScanRequest {
  /** 渲染进程生成的任务 id（用于关联 progress 事件与取消） */
  taskId: string
  /** 待处理路径，必须是绝对路径 */
  paths: string[]
  /** 目录名过滤（不区分大小写）；空字符串或未传表示直接处理路径本身 */
  dirName?: string | null
  /**
   * 目录名过滤集合（不区分大小写，按并集匹配）；优先于 `dirName`。
   * 空数组或未传时回退到 `dirName`；两者都为空表示直接处理路径本身。
   */
  dirNames?: string[]
  /**
   * 搜索匹配目录时跳过的目录名（不区分大小写）。
   * 仅在设置了目录名过滤时生效：不进入这些目录查找；目录本身命中过滤名称时仍按匹配处理。
   */
  excludeDirNames?: string[]
  /**
   * 关闭深度扫描：仅在设置了目录名过滤时生效，只匹配根路径的直接子目录。
   * 命中目录始终作为终止节点，不会进入其内部。
   */
  shallow?: boolean
  /**
   * 是否统计可跳过的后缀；未传视为 true。
   * 为 false 时主进程跳过后缀统计，`scope.extensions` 返回空数组。
   */
  collectExtensions?: boolean
}

/** `scan` 响应 */
export interface CleanupScanResult {
  taskId: string
  /** 扫描是否被取消（结果为已扫描到的部分） */
  canceled: boolean
  /** 每个待处理路径的统计；被取消时未扫描到的路径不会出现在列表中 */
  roots: CleanupRootSummary[]
  /** 仅当设置了目录名过滤时非空 */
  matches: CleanupMatchedDir[]
  /** 集合级异常原因（如 `count-limit`） */
  setAbnormalReasons: AbnormalReason[]
  /** 扫描期间实际统计到的内容；设置目录名过滤时不含待删目录内部 */
  scope: CleanupScopeSummary
}

/** `start` 请求 */
export interface CleanupDeleteRequest {
  /** 渲染进程生成的任务 id（用于关联 progress 事件与取消） */
  taskId: string
  /** 待删除目标，必须是绝对路径 */
  targets: string[]
  /** true 永久删除；false 移入回收站 */
  permanent: boolean
  /**
   * 跳过的后缀（小写、不含点）。
   * **仅在 permanent 为 true 时生效**；回收站模式整项移入回收站，不应用跳过规则。
   */
  skipExts?: string[]
  /**
   * 各目标的扫描统计（仅回收站模式使用）：与 `targets` 按下标对应，
   * 用来读取大小与文件数而不必再遍历目录。过滤模式下 `matches` 的字节数恒为 0，
   * 未提供或为 0 时主进程会补一次遍历统计。
   */
  targetStats?: CleanupTargetStat[]
}

/** 扫描阶段给某个目标留下的已知统计（用于回收站模式审计/结果） */
export interface CleanupTargetStat {
  /** 文件数；过滤模式命中目录为 0 */
  fileCount: number
  /** 字节数；过滤模式命中目录为 0 */
  totalBytes: number
}

/** 单个目标的执行结果 */
export interface CleanupItemResult {
  path: string
  status: ItemStatus
  deletedFiles: number
  skippedFiles: number
  failedFiles: number
  /** 已释放字节数（永久删除模式为删除文件大小之和；回收站模式为移入回收站前统计的大小） */
  freedBytes: number
  /** 错误信息，最多保留前 20 条；每条形如 `EPERM <路径>: <原因>` */
  errors: string[]
}

/** `start` 响应 */
export interface CleanupDeleteResult {
  taskId: string
  /** 是否被用户取消（剩余目标标记为 `cancelled`） */
  canceled: boolean
  items: CleanupItemResult[]
  /** 存在权限类失败（EACCES / EPERM）且当前进程未提权时为 true */
  needsElevation: boolean
}

/** `cancelScan` / `cancel` 请求 */
export interface CleanupCancelRequest {
  taskId: string
}

/** 扫描进度事件 */
export interface CleanupScanProgressEvent {
  taskId: string
  phase: 'scan'
  /** 已扫描（readdir）的目录数 */
  scannedDirs: number
  /** 已命中的匹配目录数 */
  matched: number
}

/** 删除进度事件（按目标逐项上报，百分比按目标项数） */
export interface CleanupDeleteProgressEvent {
  taskId: string
  phase: 'delete'
  /** 当前目标路径 */
  target: string
  /** 当前目标在本次请求中的下标（从 0 开始） */
  index: number
  /** 本次请求的目标总数 */
  total: number
  /** 当前目标已处理文件数 = 已删除 + 已跳过 + 失败 */
  processed: number
  /** 当前目标已释放字节数（回收站模式为 0，直到该项完成） */
  releasedBytes: number
  deletedFiles: number
  skippedFiles: number
  failedFiles: number
  /** 全局完成百分比（0–100，按目标项数：已完成 / 总目标数） */
  percent: number
  /** 该目标已执行完毕（此事件之后该目标不再上报进度） */
  itemDone: boolean
}

/** `openQuitConfirm` 事件负载：删除进行中请求退出确认 */
export interface CleanupQuitConfirmRequest {
  /** 当前删除任务 id；渲染进程回复时带回 */
  taskId: string
  /** 当前任务的目标总数 */
  totalTargets: number
  /** 已完成的目标数 */
  finishedTargets: number
  /** 全局完成百分比（0–100，按目标项数） */
  percent: number
}

/** `confirmQuit` 请求：渲染进程对退出确认的答复 */
export interface CleanupQuitConfirmReply {
  /** 对应的删除任务 id */
  taskId: string
  /** `quit`：取消删除并退出；`stay`：留在应用内，删除继续 */
  action: 'quit' | 'stay'
}

/** `progress` 通道的事件负载，按 `phase` 区分 */
export type CleanupProgressEvent = CleanupScanProgressEvent | CleanupDeleteProgressEvent
