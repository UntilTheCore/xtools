import { useCallback, useEffect, useSyncExternalStore } from 'react'
import { SETTINGS_CHANNELS, type Settings, type ThemeMode } from '@shared/settings-ipc'
import { invoke } from '@/lib/ipc'

const DARK_QUERY = '(prefers-color-scheme: dark)'

function resolveTheme(mode: ThemeMode): 'light' | 'dark' {
  if (mode !== 'system') return mode
  return window.matchMedia(DARK_QUERY).matches ? 'dark' : 'light'
}

export function applyTheme(mode: ThemeMode): void {
  document.documentElement.dataset.theme = resolveTheme(mode)
}

// ── 主题模式：模块级外部 store，保证外壳与设置页共享同一份状态 ─────
let mode: ThemeMode = 'system'
let loaded = false
const listeners = new Set<() => void>()

function emit(): void {
  for (const listener of listeners) listener()
}

export function getThemeMode(): ThemeMode {
  return mode
}

export function subscribeThemeMode(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** 读取一次持久化的主题设置（已读取过则跳过）。 */
export function loadThemeMode(): void {
  if (loaded) return
  loaded = true
  invoke<Settings>(SETTINGS_CHANNELS.get)
    .then((settings) => {
      mode = settings.theme
      emit()
    })
    .catch(() => {
      // 读取设置失败时保持默认（跟随系统）
    })
}

/** 切换主题模式并写回设置。 */
export function setThemeMode(next: ThemeMode): void {
  mode = next
  emit()
  void invoke(SETTINGS_CHANNELS.update, { theme: next }).catch(() => {
    // 写入失败时仅影响本次会话的持久化
  })
}

export function useTheme(): { mode: ThemeMode; setMode: (mode: ThemeMode) => void } {
  const current = useSyncExternalStore(subscribeThemeMode, getThemeMode)

  useEffect(() => {
    loadThemeMode()
  }, [])

  useEffect(() => {
    applyTheme(current)
    if (current !== 'system') return

    const media = window.matchMedia(DARK_QUERY)
    const onChange = () => applyTheme('system')
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [current])

  const setMode = useCallback((next: ThemeMode) => setThemeMode(next), [])

  return { mode: current, setMode }
}
