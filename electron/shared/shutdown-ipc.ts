/**
 * 定时关机 IPC 契约（主进程与渲染进程共用）。
 *
 * 调度方式：
 * - Windows：应用内计时，到点先执行优雅关机（受控程序，如挂起 VMware 虚拟机），
 *   完成或超时后调用 `shutdown /s /t 0` 关机。
 * - macOS：应用内计时，到点用 osascript 触发关机。
 * - 应用退出即取消（退出前由 main 确认）。
 * - 其他平台：不支持。
 */

export const SHUTDOWN_CHANNELS = {
  /** 读取当前任务状态 */
  get: 'xtools:shutdown:get',
  /** 安排关机（已存在任务时先撤销旧任务） */
  schedule: 'xtools:shutdown:schedule',
  /** 取消当前任务 */
  cancel: 'xtools:shutdown:cancel',
  /** 对当前任务立即执行一次关机流程（不修改原任务 force） */
  startImmediate: 'xtools:shutdown:startImmediate',
  /** 打开固定位置的关机失败日志 */
  openFailureLog: 'xtools:shutdown:openFailureLog',
  /** 关闭指定的失败提示 */
  dismissFailureNotice: 'xtools:shutdown:dismissFailureNotice',
  /** 渲染进程告知主进程界面已挂载，可接收 openCancelDialog 事件 */
  rendererReady: 'xtools:shutdown:rendererReady',
  /** 主进程 → 渲染进程：任务状态变化（执行、失败、外部撤销） */
  state: 'xtools:shutdown:state',
  /** 主进程 → 渲染进程：请求打开"取消定时关机"确认弹窗（托盘菜单触发） */
  openCancelDialog: 'xtools:shutdown:openCancelDialog',
} as const

export type ShutdownChannel = (typeof SHUTDOWN_CHANNELS)[keyof typeof SHUTDOWN_CHANNELS]

/** 调度方式：应用内计时 / 不支持 */
export type ShutdownMode = 'timer' | 'unsupported'

/** 已安排的关机任务；同时只允许一个，并持久化到 settings.json */
export interface ScheduledShutdown {
  /** 计划执行时刻（epoch 毫秒） */
  scheduledAt: number
  /** 是否强制关闭未响应程序（Windows 传 /f） */
  force: boolean
}

export interface ShutdownFailureNotice {
  /** 单调递增的提示编号，用于区分重复失败 */
  id: number
  /** 关机失败，或失败日志本身写入失败 */
  kind: 'shutdown-failed' | 'log-write-failed'
}

/** 状态类 IPC 的响应，也是 `state` 事件的负载 */
export interface ShutdownState {
  mode: ShutdownMode
  /** 当前任务；null 表示没有安排 */
  task: ScheduledShutdown | null
  /** 待用户确认的失败提示；重新安排或开始新流程后清空 */
  failureNotice: ShutdownFailureNotice | null
  /** 是否正在执行关机流程（此时取消/推迟与优雅关机设置均被锁定） */
  executing: boolean
}

/** `schedule` 请求 */
export interface ShutdownScheduleRequest {
  /** 计划执行时刻（epoch 毫秒），必须晚于当前时间 */
  scheduledAt: number
  force: boolean
}

/** `startImmediate` 请求 */
export interface ShutdownImmediateRequest {
  /** 本次立即执行临时使用的强制选项；不写回任务 */
  force: boolean
}

/** `openFailureLog` 的响应 */
export interface OpenFailureLogResult {
  status: 'opened' | 'empty' | 'revealed' | 'failed'
}
