import { app } from 'electron'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DEFAULT_SETTINGS, type Settings } from '../shared/settings-ipc'

function settingsFile(): string {
  return join(app.getPath('userData'), 'settings.json')
}

function readSettings(): Settings {
  try {
    const parsed = JSON.parse(readFileSync(settingsFile(), 'utf8')) as Partial<Settings>
    const gracefulPrograms =
      parsed.gracefulPrograms &&
      typeof parsed.gracefulPrograms === 'object' &&
      !Array.isArray(parsed.gracefulPrograms)
        ? parsed.gracefulPrograms
        : {}
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      gracefulPrograms: {
        ...DEFAULT_SETTINGS.gracefulPrograms,
        ...gracefulPrograms,
      },
    }
  } catch {
    // 文件不存在或已损坏：回退到默认值
    return { ...DEFAULT_SETTINGS }
  }
}

function writeSettings(settings: Settings): void {
  const file = settingsFile()
  const temp = `${file}.tmp`
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(temp, JSON.stringify(settings, null, 2), 'utf8')
  renameSync(temp, file)
}

export function getSettings(): Settings {
  return readSettings()
}

export function updateSettings(patch: Partial<Settings>): Settings {
  const next: Settings = { ...readSettings(), ...patch }
  writeSettings(next)
  return next
}
