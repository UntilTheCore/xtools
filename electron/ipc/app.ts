import { app, ipcMain } from 'electron'
import { getElevationState, relaunchAsAdmin } from '../services/elevation'
import { APP_CHANNELS, type AppInfo } from '../shared/app-ipc'

export function registerAppIpc(): void {
  ipcMain.handle(APP_CHANNELS.info, async (): Promise<AppInfo> => {
    const elevation = await getElevationState()
    return {
      platform: elevation.platform,
      appVersion: app.getVersion(),
      elevated: elevation.elevated,
      canRelaunchAsAdmin: elevation.canRelaunchAsAdmin,
    }
  })

  ipcMain.handle(APP_CHANNELS.relaunchAsAdmin, async (): Promise<void> => {
    await relaunchAsAdmin()
  })
}
