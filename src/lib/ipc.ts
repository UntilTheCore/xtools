export interface XtoolsBridge {
  invoke(channel: string, payload?: unknown): Promise<unknown>
  on(channel: string, cb: (data: unknown) => void): () => void
  /** 拖拽文件 / 目录的真实路径；不可用或非磁盘文件时返回空字符串 */
  getPathForFile(file: File): string
  platform: NodeJS.Platform
  appVersion: string
}

declare global {
  interface Window {
    xtools: XtoolsBridge
  }
}

/** 所有通道名必须以 `xtools:` 开头，否则 preload 会拒绝。 */
export function invoke<T>(channel: string, payload?: unknown): Promise<T> {
  return window.xtools.invoke(channel, payload) as Promise<T>
}

export function subscribe<T>(channel: string, cb: (data: T) => void): () => void {
  return window.xtools.on(channel, (data) => cb(data as T))
}

export const platform: NodeJS.Platform = window.xtools.platform

/**
 * 读取拖入文件 / 目录的绝对路径。
 * 过滤掉取不到路径的项（空字符串）并按原顺序去重。
 */
export function getDroppedPaths(files: FileList | File[]): string[] {
  const list: File[] = Array.isArray(files) ? files : Array.from(files)
  const seen = new Set<string>()
  const paths: string[] = []

  for (const file of list) {
    let path = ''
    try {
      path = window.xtools.getPathForFile(file)
    } catch {
      // 非 File 对象或桥接不可用：按取不到路径处理
      path = ''
    }
    if (!path || seen.has(path)) continue
    seen.add(path)
    paths.push(path)
  }

  return paths
}
