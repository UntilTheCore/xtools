/**
 * 优雅关机（主进程单例）。
 *
 * 读取持久化设置，在 xtools 定时关机到点后、发起系统关机前执行受控程序的优雅行为：
 * 当前仅 Windows + VMware Workstation：挂起所有正在运行的虚拟机。
 * 失败与超时会输出到控制台并汇总到返回结果；定时到点流程由调度器记录后继续最终关机，
 * 立即关机流程由调度器按 fail-closed 处理并中止最终关机命令。
 */
import type {
  GracefulPlatform,
  GracefulProgramId,
  GracefulProgramItem,
  GracefulUpdateRequest,
} from '../shared/graceful-ipc'
import type { Settings } from '../shared/settings-ipc'
import { getSettings, updateSettings } from './settings'
import {
  DEFAULT_GRACEFUL_TIMEOUT_MS,
  detectVmware,
  suspendAllVirtualMachines,
  type DetectVmwareOptions,
  type RunProcess,
  type VmwareInstallation,
  type VmwareSuspendResult,
} from './vmware'

export interface GracefulPreset {
  id: GracefulProgramId
  name: string
  description: string
  /** 执行阶段状态文案中的动作短语 */
  actionLabel: string
  /** 程序支持的平台 */
  platforms: readonly GracefulPlatform[]
}

export const GRACEFUL_PRESETS: readonly GracefulPreset[] = [
  {
    id: 'vmware-workstation',
    name: 'VMware Workstation',
    description: '关机前挂起所有正在运行的虚拟机',
    actionLabel: '挂起 VMware 虚拟机',
    platforms: ['win32'],
  },
]

export interface GracefulProgramDescriptor {
  /** 程序清单项（不含图标 data URL） */
  item: Omit<GracefulProgramItem, 'iconDataUrl'>
  /** 用于提取图标的可执行文件路径 */
  iconSourcePath: string | null
}

export interface ResolvedGracefulPrograms {
  platform: NodeJS.Platform
  detection: VmwareInstallation | null
  programs: Array<{ preset: GracefulPreset; descriptor: GracefulProgramDescriptor }>
}

export interface GracefulConfig {
  enabled: boolean
  programs: Record<GracefulProgramId, boolean>
}

export interface GracefulRunSummary {
  /** 是否实际执行了至少一个受控程序 */
  executed: boolean
  failures: string[]
}

export function getGracefulConfig(): GracefulConfig {
  const settings = getSettings()
  const programs = {} as Record<GracefulProgramId, boolean>
  for (const preset of GRACEFUL_PRESETS) {
    programs[preset.id] = settings.gracefulPrograms?.[preset.id] !== false
  }
  return { enabled: settings.gracefulShutdownEnabled !== false, programs }
}

export function updateGracefulConfig(patch: GracefulUpdateRequest): void {
  const next: Partial<Pick<Settings, 'gracefulShutdownEnabled' | 'gracefulPrograms'>> = {}
  if (typeof patch?.enabled === 'boolean') next.gracefulShutdownEnabled = patch.enabled
  if (patch?.programs && typeof patch.programs === 'object') {
    const programs = { ...getGracefulConfig().programs }
    for (const preset of GRACEFUL_PRESETS) {
      const value = patch.programs[preset.id]
      if (typeof value === 'boolean') programs[preset.id] = value
    }
    next.gracefulPrograms = programs
  }
  if (Object.keys(next).length > 0) updateSettings(next)
}

/** 解析当前平台下各预设程序的可用性、生效平台与图标来源 */
export async function resolveGracefulPrograms(
  options: DetectVmwareOptions = {},
): Promise<ResolvedGracefulPrograms> {
  const platform = options.platform ?? process.platform
  const detection = platform === 'win32' ? await detectVmware({ ...options, platform }) : null
  const programs = GRACEFUL_PRESETS.map((preset) => {
    const supported = (preset.platforms as readonly string[]).includes(platform)
    let available = false
    let unavailableReason: string | null = null
    let iconSourcePath: string | null = null
    if (!supported) {
      unavailableReason = '当前平台不支持'
    } else if (preset.id === 'vmware-workstation') {
      if (detection) {
        available = true
        iconSourcePath = detection.iconPath
      } else {
        unavailableReason = '未检测到 VMware Workstation'
      }
    }
    const descriptor: GracefulProgramDescriptor = {
      item: {
        id: preset.id,
        name: preset.name,
        description: preset.description,
        actionLabel: preset.actionLabel,
        platforms: [...preset.platforms],
        supported,
        available,
        unavailableReason,
      },
      iconSourcePath,
    }
    return { preset, descriptor }
  })
  return { platform, detection, programs }
}

function describeSuspendFailure(result: VmwareSuspendResult): string {
  const parts: string[] = []
  if (result.error) parts.push(result.error)
  for (const failure of result.failed) parts.push(`${failure.vm}：${failure.error}`)
  if (result.timedOut) parts.push('执行超时')
  if (result.remaining.length > 0) {
    parts.push(`复核仍有 ${result.remaining.length} 台虚拟机运行中`)
  }
  return parts.join('；') || '未知错误'
}

export interface RunGracefulOptions {
  platform?: NodeJS.Platform
  detect?: DetectVmwareOptions
  run?: RunProcess
  timeoutMs?: number
  now?: () => number
  /** 测试注入配置；默认读取持久化设置 */
  config?: GracefulConfig
}

/**
 * 执行优雅关机：仅处理总开关开启且程序开关开启、当前平台支持、检测到可用的程序。
 * 失败或超时只记录日志并通过 failures 返回：定时到点流程继续最终关机，
 * 立即关机流程由调度器 fail-closed 中止最终关机命令。
 */
export async function runGracefulShutdown(options: RunGracefulOptions = {}): Promise<GracefulRunSummary> {
  const platform = options.platform ?? process.platform
  if (platform !== 'win32') return { executed: false, failures: [] }

  const config = options.config ?? getGracefulConfig()
  if (!config.enabled) return { executed: false, failures: [] }
  if (!GRACEFUL_PRESETS.some((preset) => config.programs[preset.id])) {
    return { executed: false, failures: [] }
  }

  const timeoutMs = options.timeoutMs ?? DEFAULT_GRACEFUL_TIMEOUT_MS
  const now = options.now ?? Date.now
  const deadline = now() + timeoutMs
  const resolved = await resolveGracefulPrograms({ ...options.detect, platform })
  const failures: string[] = []
  let executed = false

  for (const { preset, descriptor } of resolved.programs) {
    const { item } = descriptor
    if (!item.supported || !item.available) {
      if (item.supported && config.programs[item.id]) {
        console.warn(`[xtools] 优雅关机跳过 ${item.name}：${item.unavailableReason ?? '不可用'}`)
      }
      continue
    }
    if (!config.programs[item.id]) continue

    executed = true
    const remaining = deadline - now()
    if (remaining <= 0) {
      const message = `${item.name}：总耗时超过 ${Math.round(timeoutMs / 1000)} 秒`
      failures.push(message)
      console.warn(`[xtools] 优雅关机失败：${message}`)
      continue
    }

    if (preset.id === 'vmware-workstation') {
      if (!resolved.detection) {
        const message = `${item.name}：未检测到安装`
        failures.push(message)
        console.warn(`[xtools] 优雅关机失败：${message}`)
        continue
      }
      const result = await suspendAllVirtualMachines(resolved.detection.vmrunPath, {
        run: options.run,
        timeoutMs: remaining,
        now,
      })
      if (result.ok) {
        console.info(`[xtools] 优雅关机：已挂起 ${result.suspended.length} 台虚拟机`)
      } else {
        const message = `${item.name}：${describeSuspendFailure(result)}`
        failures.push(message)
        console.warn(`[xtools] 优雅关机失败：${message}`)
      }
    }
  }

  return { executed, failures }
}
