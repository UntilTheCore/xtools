const UNITS = ['B', 'KB', 'MB', 'GB', 'TB', 'PB']

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes)) return '0 B'

  const sign = bytes < 0 ? '-' : ''
  let value = Math.abs(bytes)
  let unit = 0
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024
    unit += 1
  }

  const text =
    unit === 0 ? String(Math.round(value)) : value.toFixed(value >= 100 ? 0 : value >= 10 ? 1 : 2)
  return `${sign}${text} ${UNITS[unit]}`
}

export function formatCount(n: number): string {
  if (!Number.isFinite(n)) return '0'
  return new Intl.NumberFormat('zh-CN').format(Math.round(n))
}
