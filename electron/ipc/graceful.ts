import { app, ipcMain } from 'electron'
import {
  GRACEFUL_CHANNELS,
  type GracefulProgramItem,
  type GracefulState,
  type GracefulUpdateRequest,
} from '../shared/graceful-ipc'
import {
  getGracefulConfig,
  resolveGracefulPrograms,
  updateGracefulConfig,
} from '../services/gracefulShutdown'
import { isShutdownExecuting } from '../services/shutdownScheduler'

const iconCache = new Map<string, Promise<string | null>>()

/** 从程序可执行文件提取 16px 图标，返回 PNG data URL；失败返回 null */
function iconDataUrl(path: string | null): Promise<string | null> {
  if (!path) return Promise.resolve(null)
  const cached = iconCache.get(path)
  if (cached) return cached
  const promise = app
    .getFileIcon(path, { size: 'small' })
    .then((image) => (image.isEmpty() ? null : image.toDataURL()))
    .catch(() => null)
  iconCache.set(path, promise)
  return promise
}

async function buildGracefulState(): Promise<GracefulState> {
  const config = getGracefulConfig()
  const resolved = await resolveGracefulPrograms()
  const items: GracefulProgramItem[] = await Promise.all(
    resolved.programs.map(async ({ descriptor }) => ({
      ...descriptor.item,
      iconDataUrl:
        descriptor.item.available && descriptor.iconSourcePath
          ? await iconDataUrl(descriptor.iconSourcePath)
          : null,
    })),
  )
  return { enabled: config.enabled, programs: config.programs, items }
}

export function registerGracefulIpc(): void {
  ipcMain.handle(GRACEFUL_CHANNELS.get, () => buildGracefulState())
  ipcMain.handle(GRACEFUL_CHANNELS.update, async (_event, patch: GracefulUpdateRequest) => {
    if (isShutdownExecuting()) {
      throw new Error('定时关机正在执行，暂时无法修改优雅关机设置')
    }
    updateGracefulConfig(patch)
    return buildGracefulState()
  })
}
