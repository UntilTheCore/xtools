/**
 * 定时关机调度器的 Electron 适配层。
 *
 * 核心状态机位于 shutdownSchedulerCore.ts（不依赖 Electron，可注入测试）；
 * 本文件只负责接入设置、系统命令、失败日志、计时器与电源锁。
 */
import { app, powerSaveBlocker } from 'electron'
import { spawn } from 'node:child_process'
import type {
  ShutdownImmediateRequest,
  ShutdownMode,
  ShutdownScheduleRequest,
  ShutdownState,
} from '../shared/shutdown-ipc'
import { runGracefulShutdown } from './gracefulShutdown'
import { decodeCommandOutput } from './portScanner'
import { getSettings, updateSettings } from './settings'
import {
  appendShutdownFailureLog,
  shutdownFailureLogPath,
} from './shutdownFailureLog'
import {
  createShutdownScheduler,
  type ShutdownCommandResult,
} from './shutdownSchedulerCore'

type Listener = (state: ShutdownState) => void

let powerBlockerId: number | null = null

function startPowerBlocker(): void {
  if (powerBlockerId !== null) return
  powerBlockerId = powerSaveBlocker.start('prevent-app-suspension')
}

function stopPowerBlocker(): void {
  if (powerBlockerId === null) return
  if (powerSaveBlocker.isStarted(powerBlockerId)) powerSaveBlocker.stop(powerBlockerId)
  powerBlockerId = null
}

function runCommand(command: string, args: string[]): Promise<ShutdownCommandResult> {
  return new Promise((resolve) => {
    let child: ReturnType<typeof spawn>
    try {
      child = spawn(command, args, { windowsHide: true })
    } catch (error) {
      resolve({
        ok: false,
        code: null,
        message: error instanceof Error ? error.message : String(error),
      })
      return
    }

    const stdout: Buffer[] = []
    const stderr: Buffer[] = []
    let settled = false
    const finish = (result: ShutdownCommandResult): void => {
      if (settled) return
      settled = true
      resolve(result)
    }

    child.stdout?.on('data', (chunk: Buffer) => stdout.push(chunk))
    child.stderr?.on('data', (chunk: Buffer) => stderr.push(chunk))
    child.on('error', (error) => {
      finish({ ok: false, code: null, message: error.message })
    })
    child.on('close', (code) => {
      // Windows 命令行工具按控制台代码页（中文系统为 GBK）输出，统一解码避免乱码
      const out = decodeCommandOutput(stdout).trim()
      const err = decodeCommandOutput(stderr).trim()
      finish({ ok: code === 0, code, message: err || out })
    })
  })
}

const scheduler = createShutdownScheduler({
  platform: process.platform,
  now: Date.now,
  getTask: () => getSettings().scheduledShutdown ?? null,
  setTask: (task) => {
    updateSettings({ scheduledShutdown: task })
  },
  runGraceful: () => runGracefulShutdown(),
  runCommand,
  appendFailure: (entry) =>
    appendShutdownFailureLog(shutdownFailureLogPath(app.getPath('userData')), entry),
  timer: {
    set: (callback, delayMs) => setTimeout(callback, delayMs),
    clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  },
  startPowerBlocker,
  stopPowerBlocker,
  logger: {
    info: (...args) => console.info(...args),
    warn: (...args) => console.warn(...args),
    error: (...args) => console.error(...args),
  },
  isProcessAlive: () => process.exitCode === undefined || process.exitCode === 0,
})

export function shutdownMode(): ShutdownMode {
  return scheduler.mode()
}

export function getShutdownState(): ShutdownState {
  return scheduler.getState()
}

/** 是否存在进行中的任务（main 退出确认与托盘菜单使用） */
export function hasPendingShutdown(): boolean {
  return scheduler.hasPendingShutdown()
}

/** 是否正在执行关机流程（优雅关机设置 IPC 据此拒绝更新） */
export function isShutdownExecuting(): boolean {
  return scheduler.isExecuting()
}

/** 订阅状态变化；返回取消订阅函数 */
export function onShutdownStateChange(listener: Listener): () => void {
  return scheduler.onStateChange(listener)
}

/** 启动时恢复任务并清理旧系统计划 */
export function initShutdownScheduler(): void {
  scheduler.init()
}

export async function scheduleShutdown(request: ShutdownScheduleRequest): Promise<ShutdownState> {
  return scheduler.schedule(request)
}

export async function cancelShutdown(): Promise<ShutdownState> {
  return scheduler.cancel()
}

export async function startImmediateShutdown(
  request: ShutdownImmediateRequest,
): Promise<ShutdownState> {
  return scheduler.startImmediate(request)
}

export function dismissFailureNotice(id: number): ShutdownState {
  return scheduler.dismissFailureNotice(id)
}
