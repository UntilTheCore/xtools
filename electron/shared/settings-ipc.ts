import type { GracefulProgramId } from './graceful-ipc'
import type { ScheduledShutdown } from './shutdown-ipc'

export type ThemeMode = 'system' | 'light' | 'dark'

/** 系统工具页功能面板的默认展开行为 */
export type SystemToolsExpandMode = 'collapsed' | 'expanded' | 'first'

export interface SkipCombo {
  name: string
  exts: string[]
}

export interface Settings {
  theme: ThemeMode
  permanentDelete: boolean
  abnormalMaxCount: number
  abnormalMaxSizeGB: number
  abnormalMaxDepth: number
  /** 是否启用目录过滤（仅在填写目录名时生效） */
  excludeDirsEnabled: boolean
  /** 扫描时跳过的目录名（不区分大小写，仅在填写目录名时生效） */
  excludeDirNames: string[]
  commonDirNames: string[]
  /** 上次执行时使用的目录名集合；页面加载时默认填入，空数组表示没有历史 */
  lastDirNames: string[]
  skipCombos: SkipCombo[]
  recentPorts: number[]
  /** 已安排的定时关机；null 表示没有任务 */
  scheduledShutdown: ScheduledShutdown | null
  /** 系统工具页功能面板的默认展开行为 */
  systemToolsExpandMode: SystemToolsExpandMode
  /** 是否启用优雅关机（关机前执行受控程序的优雅行为）；默认开启 */
  gracefulShutdownEnabled: boolean
  /** 各受控程序的启用状态；默认全部开启 */
  gracefulPrograms: Record<GracefulProgramId, boolean>
}

export const DEFAULT_SETTINGS: Settings = {
  theme: 'system',
  permanentDelete: true,
  abnormalMaxCount: 500,
  abnormalMaxSizeGB: 20,
  abnormalMaxDepth: 12,
  excludeDirsEnabled: true,
  excludeDirNames: [
    // 版本控制
    '.git',
    '.svn',
    '.hg',
    // 编辑器 / IDE
    '.idea',
    '.vscode',
    '.vs',
    '.fleet',
    '.history',
    // AI Agent
    '.trae',
    '.qoder',
    '.cursor',
    '.claude',
    '.windsurf',
    '.kiro',
    '.codex',
    '.aider',
    '.gemini',
    // 前端依赖 / 构建缓存
    'node_modules',
    '.pnpm-store',
    '.yarn',
    '.next',
    '.nuxt',
    '.svelte-kit',
    '.astro',
    '.output',
    '.turbo',
    '.parcel-cache',
    '.cache',
    '.expo',
    '.vercel',
    '.netlify',
    '.angular',
    'coverage',
    '.nyc_output',
    // Python
    '__pycache__',
    '.pytest_cache',
    '.mypy_cache',
    '.ruff_cache',
    '.tox',
    '.nox',
    '.venv',
    'venv',
    '.eggs',
    '.ipynb_checkpoints',
    // 其他构建产物 / 依赖
    'dist',
    'build',
    'target',
    'out',
    'obj',
    '.gradle',
    '.terraform',
    'Pods',
    '.dart_tool',
  ],
  commonDirNames: ['node_modules', '.next', 'dist', 'target', '__pycache__'],
  lastDirNames: [],
  skipCombos: [],
  recentPorts: [],
  scheduledShutdown: null,
  systemToolsExpandMode: 'collapsed',
  gracefulShutdownEnabled: true,
  gracefulPrograms: { 'vmware-workstation': true },
}

export const SETTINGS_CHANNELS = {
  get: 'xtools:settings:get',
  update: 'xtools:settings:update',
} as const
