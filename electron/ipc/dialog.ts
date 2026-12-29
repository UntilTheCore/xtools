import { BrowserWindow, dialog, ipcMain } from 'electron'
import { DIALOG_CHANNELS, type PickPathsResult } from '../shared/dialog-ipc'

export function registerDialogIpc(): void {
  ipcMain.handle(DIALOG_CHANNELS.pickPaths, async (event): Promise<PickPathsResult> => {
    const options: Electron.OpenDialogOptions = {
      properties: ['openDirectory', 'multiSelections'],
    }
    const parent = BrowserWindow.fromWebContents(event.sender)
    const result = parent
      ? await dialog.showOpenDialog(parent, options)
      : await dialog.showOpenDialog(options)

    return { paths: result.canceled ? [] : result.filePaths, canceled: result.canceled }
  })
}
