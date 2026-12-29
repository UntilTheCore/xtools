import { contextBridge, ipcRenderer, webUtils } from 'electron'

const CHANNEL_PREFIX = 'xtools:'
const VERSION_ARG = '--xtools-app-version='

interface XtoolsBridge {
  invoke(channel: string, payload?: unknown): Promise<unknown>
  on(channel: string, cb: (data: unknown) => void): () => void
  /** 拖拽文件 / 目录的真实路径；不可用或非磁盘文件时返回空字符串 */
  getPathForFile(file: unknown): string
  platform: NodeJS.Platform
  appVersion: string
}

function isAllowed(channel: string): boolean {
  return channel.startsWith(CHANNEL_PREFIX)
}

const versionArg = process.argv.find((arg) => arg.startsWith(VERSION_ARG))

const bridge: XtoolsBridge = {
  invoke(channel, payload) {
    if (!isAllowed(channel)) {
      return Promise.reject(new Error(`[xtools] 非法 IPC 通道：${channel}`))
    }
    return ipcRenderer.invoke(channel, payload)
  },
  on(channel, cb) {
    if (!isAllowed(channel)) {
      throw new Error(`[xtools] 非法 IPC 通道：${channel}`)
    }
    const listener = (_event: Electron.IpcRendererEvent, data: unknown) => cb(data)
    ipcRenderer.on(channel, listener)
    return () => {
      ipcRenderer.off(channel, listener)
    }
  },
  getPathForFile(file) {
    try {
      return webUtils.getPathForFile(file as never)
    } catch {
      // 非 File 对象、模块不可用或文件不在磁盘上
      return ''
    }
  },
  platform: process.platform,
  appVersion: versionArg ? versionArg.slice(VERSION_ARG.length) : '',
}

contextBridge.exposeInMainWorld('xtools', bridge)
