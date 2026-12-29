/**
 * 定时关机的时长格式化（主进程托盘与渲染进程共用）。
 * 不依赖 Electron / DOM，可在 node 环境直接测试。
 */

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

/** 精确剩余时长：`MM:SS` 或 `HH:MM:SS`（向上取整到秒） */
export function formatRemaining(ms: number): string {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000))
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  return hours > 0 ? `${pad(hours)}:${pad(minutes)}:${pad(seconds)}` : `${pad(minutes)}:${pad(seconds)}`
}

/** 粗粒度剩余时长文案（托盘菜单用）：`1 小时 30 分` / `29 分钟` / `45 秒` */
export function formatRemainingText(ms: number): string {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000))
  if (totalSeconds >= 3600) {
    const hours = Math.floor(totalSeconds / 3600)
    const minutes = Math.ceil((totalSeconds % 3600) / 60)
    return minutes > 0 ? `${hours} 小时 ${minutes} 分` : `${hours} 小时`
  }
  if (totalSeconds >= 60) return `${Math.ceil(totalSeconds / 60)} 分钟`
  return `${totalSeconds} 秒`
}
