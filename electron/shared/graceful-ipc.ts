/**
 * 优雅关机 IPC 契约（主进程与渲染进程共用）。
 *
 * 当前仅 Windows 实现，预设程序为 VMware Workstation（关机前挂起所有运行中虚拟机）。
 * 程序条目声明生效平台列表，渲染进程据此展示平台标识、筛选与禁用状态。
 */

/** 平台标识：覆盖平台图标展示与筛选 */
export type GracefulPlatform = 'win32' | 'darwin'

/** 平台筛选值：全部或某个具体平台 */
export type GracefulPlatformFilter = 'all' | GracefulPlatform

export const GRACEFUL_PROGRAM_IDS = ['vmware-workstation'] as const
export type GracefulProgramId = (typeof GRACEFUL_PROGRAM_IDS)[number]

/** 优雅关机程序清单项（含主进程探测到的可用性与图标） */
export interface GracefulProgramItem {
  id: GracefulProgramId
  name: string
  /** 行为说明，例如“关机前挂起所有正在运行的虚拟机” */
  description: string
  /** 执行阶段状态文案中的动作短语 */
  actionLabel: string
  /** 程序支持/生效的平台列表 */
  platforms: GracefulPlatform[]
  /** 当前运行平台是否在该程序的生效平台内 */
  supported: boolean
  /** 当前平台是否检测到可用程序（仅 supported 为 true 时有意义） */
  available: boolean
  /** 不可用原因（当前平台不支持 / 未检测到安装）；可用时为 null */
  unavailableReason: string | null
  /** 运行时提取的程序图标 data URL；不可用或提取失败时为 null */
  iconDataUrl: string | null
}

/** `get` / `update` 的响应 */
export interface GracefulState {
  /** 优雅关机总开关 */
  enabled: boolean
  /** 各受控程序的启用状态 */
  programs: Record<GracefulProgramId, boolean>
  /** 预设程序清单 */
  items: GracefulProgramItem[]
}

/** `update` 请求：只修改传入的字段 */
export interface GracefulUpdateRequest {
  enabled?: boolean
  programs?: Partial<Record<GracefulProgramId, boolean>>
}

export const GRACEFUL_CHANNELS = {
  /** 读取优雅关机状态（设置 + 程序清单 + 图标） */
  get: 'xtools:graceful:get',
  /** 更新优雅关机设置并返回最新状态 */
  update: 'xtools:graceful:update',
} as const
