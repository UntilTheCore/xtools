import { ipcMain } from 'electron'
import { getSettings, updateSettings } from '../services/settings'
import { SETTINGS_CHANNELS, type Settings } from '../shared/settings-ipc'

export function registerSettingsIpc(): void {
  ipcMain.handle(SETTINGS_CHANNELS.get, () => getSettings())
  ipcMain.handle(SETTINGS_CHANNELS.update, (_event, patch: Partial<Settings>) =>
    updateSettings(patch),
  )
}
