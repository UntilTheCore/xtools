import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CLEANUP_CHANNELS } from '../../shared/cleanup-ipc'
import type { CleanupDeleteProgressEvent, CleanupDeleteResult } from '../../shared/cleanup-ipc'
import { registerCleanupIpc } from '../cleanup'

const electronMocks = vi.hoisted(() => ({
  handlers: new Map<string, (...args: unknown[]) => unknown>(),
  userDataDir: '',
  trashed: [] as string[],
  sent: [] as { channel: string; payload: unknown }[],
  sender: {
    id: 1,
    isDestroyed: () => false,
    send: (channel: string, payload: unknown) => {
      electronMocks.sent.push({ channel, payload })
    },
  },
}))

vi.mock('electron', () => ({
  app: {
    getPath: () => electronMocks.userDataDir,
    quit: vi.fn(),
  },
  ipcMain: {
    handle: (channel: string, handler: (...args: unknown[]) => unknown) => {
      electronMocks.handlers.set(channel, handler)
    },
  },
  shell: {
    trashItem: async (target: string) => {
      electronMocks.trashed.push(target)
    },
  },
  BrowserWindow: {
    getAllWindows: () => [],
  },
}))

let dir = ''

function handler(channel: string): (...args: unknown[]) => Promise<unknown> {
  const registered = electronMocks.handlers.get(channel)
  if (!registered) throw new Error(`未注册 IPC 通道：${channel}`)
  return registered as (...args: unknown[]) => Promise<unknown>
}

async function invoke<T>(channel: string, request: unknown): Promise<T> {
  return (await handler(channel)({ sender: electronMocks.sender }, request)) as T
}

async function writeFileAt(path: string, content = 'x'): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, content)
}

function progressEvents<T>(phase: string): T[] {
  return electronMocks.sent
    .filter((item) => item.channel === CLEANUP_CHANNELS.progress)
    .map((item) => item.payload as { phase: string })
    .filter((event) => event.phase === phase) as T[]
}

async function auditLines(): Promise<string[]> {
  try {
    const raw = await readFile(join(dir, 'logs', 'audit.jsonl'), 'utf8')
    return raw.trim().split('\n').filter(Boolean)
  } catch {
    return []
  }
}

beforeEach(async () => {
  electronMocks.handlers.clear()
  electronMocks.sent.length = 0
  electronMocks.trashed.length = 0
  dir = await mkdtemp(join(tmpdir(), 'xtools-cleanup-ipc-'))
  electronMocks.userDataDir = dir
  registerCleanupIpc()
})

afterEach(async () => {
  await rm(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 }).catch(() => undefined)
})

describe('cleanup start IPC 进度', () => {
  it('永久删除按目标项数上报百分比，并返回逐项结果', async () => {
    const first = join(dir, 'first')
    const second = join(dir, 'second')
    await writeFileAt(join(first, 'a.txt'), 'abc')
    await writeFileAt(join(second, 'b.txt'), 'abcd')

    const result = await invoke<CleanupDeleteResult>(CLEANUP_CHANNELS.start, {
      taskId: 'd1',
      targets: [first, second],
      permanent: true,
    })

    expect(result.items.map((item) => item.status)).toEqual(['done', 'done'])

    const events = progressEvents<CleanupDeleteProgressEvent>('delete')
    const last = events.at(-1)
    expect(last?.percent).toBe(100)
    expect(last?.itemDone).toBe(true)

    const firstDone = events.find((event) => event.index === 0 && event.itemDone)
    expect(firstDone?.percent).toBe(50)
  })

  it('回收站模式逐项上报进度，百分比按目标项数计算', async () => {
    const first = join(dir, 'first')
    const second = join(dir, 'second')
    await mkdir(first, { recursive: true })
    await mkdir(second, { recursive: true })

    const result = await invoke<CleanupDeleteResult>(CLEANUP_CHANNELS.start, {
      taskId: 'd2',
      targets: [first, second],
      permanent: false,
    })

    expect(result.items.map((item) => item.status)).toEqual(['done', 'done'])
    expect(electronMocks.trashed).toHaveLength(2)

    const events = progressEvents<CleanupDeleteProgressEvent>('delete')
    const doneEvents = events.filter((event) => event.itemDone)
    expect(doneEvents).toHaveLength(2)
    expect(doneEvents[0]?.percent).toBe(50)
    expect(doneEvents[1]?.percent).toBe(100)
  })
})

describe('回收站模式的大小与文件数', () => {
  it('提供扫描统计时直接使用，不再遍历目录', async () => {
    const root = join(dir, 'project')
    await writeFileAt(join(root, 'a.txt'), 'abc')
    await writeFileAt(join(root, 'sub', 'b.txt'), 'abcd')

    const result = await invoke<CleanupDeleteResult>(CLEANUP_CHANNELS.start, {
      taskId: 'd3',
      targets: [root],
      permanent: false,
      targetStats: [{ fileCount: 2, totalBytes: 7 }],
    })

    expect(result.items[0]?.deletedFiles).toBe(2)
    expect(result.items[0]?.freedBytes).toBe(7)

    const lines = await auditLines()
    expect(lines).toHaveLength(1)
    const entry = JSON.parse(lines[0] as string) as {
      permanent: boolean
      detail: { deleted: number; freedBytes: number }
    }
    expect(entry.permanent).toBe(false)
    expect(entry.detail.deleted).toBe(2)
    expect(entry.detail.freedBytes).toBe(7)
  })

  it('没有扫描统计（目录名过滤命中）时移入前补一次遍历，结果与审计都带大小', async () => {
    const root = join(dir, 'project')
    const mod = join(root, 'node_modules')
    await writeFileAt(join(mod, 'pkg', 'a.js'), 'abc')
    await writeFileAt(join(mod, 'pkg', 'b.js'), 'abcd')
    await writeFileAt(join(root, 'keep.txt'), 'keep')

    const result = await invoke<CleanupDeleteResult>(CLEANUP_CHANNELS.start, {
      taskId: 'd4',
      targets: [mod],
      permanent: false,
      targetStats: [{ fileCount: 0, totalBytes: 0 }],
    })

    expect(result.items[0]?.status).toBe('done')
    expect(result.items[0]?.deletedFiles).toBe(2)
    expect(result.items[0]?.freedBytes).toBe(7)
    expect(electronMocks.trashed).toEqual([mod])

    const lines = await auditLines()
    const entry = JSON.parse(lines[0] as string) as {
      detail: { deleted: number; freedBytes: number }
    }
    expect(entry.detail.freedBytes).toBe(7)
  })
})

describe('真实默认目录场景', () => {
  it('目录名过滤命中 node_modules 时直接删除', async () => {
    const root = join(dir, 'project')
    const mod = join(root, 'node_modules')
    await writeFileAt(join(mod, 'pkg', 'a.js'), 'abc')
    await writeFileAt(join(mod, 'pkg', 'b.js'), 'abcd')
    await writeFileAt(join(root, 'keep.txt'), 'keep')

    const result = await invoke<CleanupDeleteResult>(CLEANUP_CHANNELS.start, {
      taskId: 'd1',
      targets: [mod],
      permanent: true,
    })
    expect(result.items[0]?.status).toBe('done')
    expect(result.items[0]?.deletedFiles).toBe(2)
    expect(result.items[0]?.freedBytes).toBe(7)
  })
})
