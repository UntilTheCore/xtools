/**
 * 端口释放 IPC 实现：扫描占用进程、结束进程（温和 / 强制）与图标。
 * 通道名与请求 / 响应类型见 electron/shared/ports-ipc.ts。
 */
import { app, ipcMain } from 'electron'
import { getElevationState, runPrivileged } from '../services/elevation'
import { isBlockedProcess, isSystemDirPath, killProcess } from '../services/killer'
import { scanPort } from '../services/portScanner'
import {
  PORT_MAX,
  PORT_MIN,
  PORTS_CHANNELS,
  isValidPort,
  type KillOutcome,
  type PortProcess,
  type PortsKillAllRequest,
  type PortsKillRequest,
  type PortsScanRequest,
  type PortsScanResult,
} from '../shared/ports-ipc'

const UNKNOWN_PROCESS_NAME = '未知进程'

function isValidPid(pid: unknown): pid is number {
  return typeof pid === 'number' && Number.isInteger(pid) && pid > 0
}

function invalidPortError(): Error {
  return new Error(`端口号必须是 ${PORT_MIN}–${PORT_MAX} 之间的整数`)
}

function resolveName(name: unknown): string {
  return typeof name === 'string' && name.trim() ? name.trim() : UNKNOWN_PROCESS_NAME
}

/** 进程图标；路径缺失或读取失败时返回 failed，由界面显示占位图标并标注"需提权" */
async function readIcon(exePath: string | undefined): Promise<{ dataUrl?: string; failed: boolean }> {
  if (!exePath) return { failed: true }
  try {
    const image = await app.getFileIcon(exePath, { size: 'normal' })
    const dataUrl = image.toDataURL()
    return dataUrl ? { dataUrl, failed: false } : { failed: true }
  } catch {
    return { failed: true }
  }
}

function privilegedKill(pid: number, signal: 'TERM' | 'KILL'): ReturnType<typeof runPrivileged> {
  return runPrivileged('kill', [signal === 'KILL' ? '-KILL' : '-TERM', String(pid)])
}

function killOne(pid: number, name: string, force: boolean): Promise<KillOutcome> {
  const platform = process.platform
  return killProcess(pid, name, {
    platform,
    force,
    selfPid: process.pid,
    privilegedKill: platform === 'darwin' ? privilegedKill : undefined,
  })
}

export function registerPortsIpc(): void {
  ipcMain.handle(
    PORTS_CHANNELS.scan,
    async (_event, request: PortsScanRequest | undefined): Promise<PortsScanResult> => {
      const port = request?.port
      if (!isValidPort(port)) throw invalidPortError()

      const platform = process.platform
      const { connections, processes, warnings } = await scanPort(port, { platform })
      const elevation = await getElevationState()

      const portProcesses = await Promise.all(
        processes.map(async (info): Promise<PortProcess> => {
          const guard = isBlockedProcess({
            pid: info.pid,
            name: info.name,
            platform,
            selfPid: process.pid,
          })
          const icon = await readIcon(info.exePath)
          return {
            pid: info.pid,
            name: info.name,
            exePath: info.exePath,
            iconDataUrl: icon.dataUrl,
            needsElevationForInfo: info.needsElevationForInfo || icon.failed,
            blocked: guard.blocked,
            blockedReason: guard.reason,
            systemDir: isSystemDirPath(info.exePath, platform),
            connections: connections.filter((connection) => connection.pid === info.pid),
          }
        }),
      )

      return {
        port,
        processes: portProcesses,
        connections,
        warnings,
        elevation,
        scannedAt: new Date().toISOString(),
      }
    },
  )

  ipcMain.handle(
    PORTS_CHANNELS.kill,
    async (_event, request: PortsKillRequest | undefined): Promise<KillOutcome> => {
      const port = request?.port
      const pid = request?.pid
      if (!isValidPort(port)) throw invalidPortError()
      if (!isValidPid(pid)) throw new Error('PID 必须是正整数')

      const force = request?.force === true
      return killOne(pid, resolveName(request?.name), force)
    },
  )

  ipcMain.handle(
    PORTS_CHANNELS.killAll,
    async (_event, request: PortsKillAllRequest | undefined): Promise<KillOutcome[]> => {
      const port = request?.port
      if (!isValidPort(port)) throw invalidPortError()

      const targets = Array.isArray(request?.targets) ? request.targets : []
      if (targets.some((target) => !isValidPid(target?.pid))) {
        throw new Error('PID 必须是正整数')
      }

      const force = request?.force === true
      const outcomes: KillOutcome[] = []
      for (const target of targets) {
        outcomes.push(await killOne(target.pid, resolveName(target.name), force))
      }
      return outcomes
    },
  )
}
