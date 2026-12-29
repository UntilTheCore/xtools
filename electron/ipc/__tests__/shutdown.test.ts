import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { SHUTDOWN_CHANNELS } from '../../shared/shutdown-ipc'
import {
  appendShutdownFailureLog,
  shutdownFailureLogPath,
} from '../../services/shutdownFailureLog'
import { registerShutdownIpc } from '../shutdown'

const electronMocks = vi.hoisted(() => ({
  handlers: new Map<string, (...args: unknown[]) => unknown>(),
  userDataDir: '',
  openPath: vi.fn(async (_path: string): Promise<string> => ''),
  showItemInFolder: vi.fn((_path: string): void => undefined),
  getAllWindows: vi.fn((): unknown[] => []),
}))

vi.mock('electron', () => ({
  app: {
    getPath: (name: string) => {
      if (name !== 'userData') throw new Error(`unexpected path: ${name}`)
      return electronMocks.userDataDir
    },
  },
  BrowserWindow: {
    getAllWindows: electronMocks.getAllWindows,
  },
  ipcMain: {
    handle: (channel: string, handler: (...args: unknown[]) => unknown) => {
      electronMocks.handlers.set(channel, handler)
    },
  },
  shell: {
    openPath: electronMocks.openPath,
    showItemInFolder: electronMocks.showItemInFolder,
  },
  powerSaveBlocker: {
    start: vi.fn(() => 1),
    isStarted: vi.fn(() => true),
    stop: vi.fn(),
  },
}))

let dir = ''
let logPath = ''

function handler(channel: string): (...args: unknown[]) => unknown {
  const registered = electronMocks.handlers.get(channel)
  if (!registered) throw new Error(`未注册 IPC 通道：${channel}`)
  return registered
}

async function appendValidEntry(): Promise<void> {
  await appendShutdownFailureLog(logPath, {
    ts: new Date().toISOString(),
    origin: 'scheduled',
    stage: 'final-shutdown',
    code: 1,
    reason: '关机失败',
  })
}

beforeAll(() => {
  registerShutdownIpc()
})

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'xtools-shutdown-ipc-'))
  logPath = shutdownFailureLogPath(dir)
  electronMocks.userDataDir = dir
  electronMocks.openPath.mockReset()
  electronMocks.showItemInFolder.mockReset()
  electronMocks.getAllWindows.mockReset()
  electronMocks.getAllWindows.mockReturnValue([])
})

afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

describe('shutdown IPC', () => {
  it('returns empty without opening the shell when there is no valid failure record', async () => {
    await mkdir(dirname(logPath), { recursive: true })
    await writeFile(logPath, '{broken\n[]\n', 'utf8')

    const result = await handler(SHUTDOWN_CHANNELS.openFailureLog)({})

    expect(result).toEqual({ status: 'empty' })
    expect(electronMocks.openPath).not.toHaveBeenCalled()
    expect(electronMocks.showItemInFolder).not.toHaveBeenCalled()
  })

  it('opens the fixed failure log path with the system default app', async () => {
    await appendValidEntry()
    electronMocks.openPath.mockResolvedValue('')

    const result = await handler(SHUTDOWN_CHANNELS.openFailureLog)({})

    expect(result).toEqual({ status: 'opened' })
    expect(electronMocks.openPath).toHaveBeenCalledWith(logPath)
    expect(electronMocks.showItemInFolder).not.toHaveBeenCalled()
  })

  it('reveals the fixed failure log when shell.openPath reports or throws an error', async () => {
    await appendValidEntry()
    electronMocks.openPath.mockResolvedValueOnce('Failed to open')

    await expect(handler(SHUTDOWN_CHANNELS.openFailureLog)({})).resolves.toEqual({
      status: 'revealed',
    })
    expect(electronMocks.showItemInFolder).toHaveBeenCalledWith(logPath)

    electronMocks.showItemInFolder.mockClear()
    electronMocks.openPath.mockRejectedValueOnce(new Error('shell unavailable'))

    await expect(handler(SHUTDOWN_CHANNELS.openFailureLog)({})).resolves.toEqual({
      status: 'revealed',
    })
    expect(electronMocks.showItemInFolder).toHaveBeenCalledWith(logPath)
  })

  it('reveals when the failure-log precheck throws', async () => {
    await mkdir(logPath, { recursive: true })

    const result = await handler(SHUTDOWN_CHANNELS.openFailureLog)({})

    expect(result).toEqual({ status: 'revealed' })
    expect(electronMocks.openPath).not.toHaveBeenCalled()
    expect(electronMocks.showItemInFolder).toHaveBeenCalledWith(logPath)
  })

  it('returns failed when both opening and revealing the failure log fail', async () => {
    await appendValidEntry()
    electronMocks.openPath.mockResolvedValueOnce('Failed to open')
    electronMocks.showItemInFolder.mockImplementationOnce(() => {
      throw new Error('reveal failed')
    })
    await expect(handler(SHUTDOWN_CHANNELS.openFailureLog)({})).resolves.toEqual({
      status: 'failed',
    })

    electronMocks.openPath.mockRejectedValueOnce(new Error('shell unavailable'))
    electronMocks.showItemInFolder.mockImplementationOnce(() => {
      throw new Error('reveal failed')
    })
    await expect(handler(SHUTDOWN_CHANNELS.openFailureLog)({})).resolves.toEqual({
      status: 'failed',
    })

    await rm(logPath, { recursive: true, force: true })
    await mkdir(logPath, { recursive: true })
    electronMocks.showItemInFolder.mockImplementationOnce(() => {
      throw new Error('reveal failed')
    })
    await expect(handler(SHUTDOWN_CHANNELS.openFailureLog)({})).resolves.toEqual({
      status: 'failed',
    })
  })
})
