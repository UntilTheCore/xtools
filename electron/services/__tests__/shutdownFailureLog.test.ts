import {
  mkdir,
  mkdtemp,
  open as openFile,
  readFile,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  appendShutdownFailureLog,
  hasShutdownFailureLog,
  normalizeFailureReason,
  pruneShutdownFailureLog,
  readShutdownFailureLog,
  SHUTDOWN_FAILURE_MAX_AGE_DAYS,
  SHUTDOWN_FAILURE_MAX_ENTRIES,
  shutdownFailureLogPath,
  type ShutdownFailureEntry,
} from '../shutdownFailureLog'

let dir = ''
let logPath = ''

function makeEntry(overrides: Partial<ShutdownFailureEntry> = {}): ShutdownFailureEntry {
  return {
    ts: new Date().toISOString(),
    origin: 'scheduled',
    stage: 'final-shutdown',
    code: 1,
    reason: '关机失败',
    ...overrides,
  }
}

async function writeRaw(entries: ShutdownFailureEntry[]): Promise<void> {
  await mkdir(dirname(logPath), { recursive: true })
  await writeFile(logPath, entries.map((entry) => `${JSON.stringify(entry)}\n`).join(''), 'utf8')
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'xtools-shutdown-log-'))
  logPath = shutdownFailureLogPath(dir)
})

afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

describe('shutdownFailureLog', () => {
  it('writes UTF-8 without BOM, LF JSONL and normalized reasons', async () => {
    const entry = makeEntry({
      ts: '2026-12-24T01:02:03.004Z',
      origin: 'immediate',
      stage: 'graceful',
      code: null,
      reason: `  第一行\r\n\t第二行 ${'😀'.repeat(1005)}  `,
    })

    await appendShutdownFailureLog(logPath, entry)

    const bytes = await readFile(logPath)
    expect([...bytes.subarray(0, 3)]).not.toEqual([0xef, 0xbb, 0xbf])
    const raw = bytes.toString('utf8')
    expect(raw).not.toContain('\r')
    expect(raw.endsWith('\n')).toBe(true)
    const lines = raw.split('\n').filter(Boolean)
    expect(lines).toHaveLength(1)

    const parsed = JSON.parse(lines[0] ?? '') as ShutdownFailureEntry
    expect(parsed).toMatchObject({
      ts: entry.ts,
      origin: 'immediate',
      stage: 'graceful',
      code: null,
    })
    expect(parsed.reason).toContain('第一行 第二行')
    expect(Array.from(parsed.reason)).toHaveLength(1000)
    expect(parsed.reason).not.toMatch(/[\u0000-\u001f\u007f-\u009f]/)
  })

  it('folds controls, replaces lone surrogates and limits by Unicode code points', () => {
    expect(normalizeFailureReason('  a\r\n\tb\u0000\u0007c  ')).toBe('a b c')
    expect(normalizeFailureReason('a\ud800b\udfffc')).toBe('a\ufffdb\ufffdc')
    expect(normalizeFailureReason('😀')).toBe('😀')
    expect(normalizeFailureReason('中'.repeat(1005))).toHaveLength(1000)
    expect(Array.from(normalizeFailureReason('😀'.repeat(1005)))).toHaveLength(1000)
  })

  it('inserts LF before appending when an existing file lacks a trailing newline', async () => {
    const older = makeEntry({
      ts: '2026-12-24T00:00:00.000Z',
      reason: 'older-without-newline',
    })
    await mkdir(dirname(logPath), { recursive: true })
    await writeFile(logPath, JSON.stringify(older), 'utf8')

    const newer = makeEntry({
      ts: '2026-12-24T00:00:01.000Z',
      reason: 'newer',
    })
    await appendShutdownFailureLog(logPath, newer)

    const raw = await readFile(logPath, 'utf8')
    const lines = raw.split('\n').filter(Boolean)
    expect(lines).toHaveLength(2)
    expect(lines.map((line) => JSON.parse(line) as ShutdownFailureEntry)).toEqual([older, newer])
    expect(await readShutdownFailureLog(logPath)).toEqual([newer, older])
  })

  it('drops a truncated old line during rotation and keeps the appended record parseable', async () => {
    await mkdir(dirname(logPath), { recursive: true })
    await writeFile(
      logPath,
      '{"ts":"2026-12-24T00:00:00.000Z","origin":"scheduled","reason":"trunc',
      'utf8',
    )
    const fresh = makeEntry({ ts: '2026-12-24T00:00:01.000Z', reason: 'fresh-record' })

    await appendShutdownFailureLog(logPath, fresh)

    const raw = await readFile(logPath, 'utf8')
    const lines = raw.split('\n').filter(Boolean)
    expect(lines).toHaveLength(1)
    expect(lines.every((line) => JSON.parse(line) !== null)).toBe(true)
    expect(JSON.parse(lines[0] ?? '') as ShutdownFailureEntry).toEqual(fresh)
    expect(await readShutdownFailureLog(logPath)).toEqual([fresh])
  })

  it('serializes concurrent appends and syncs each FileHandle after writing', async () => {
    const events: string[] = []
    let activeWrites = 0
    let maxActiveWrites = 0

    const dependencies = {
      open: async (path: string, flags: 'a' | 'w') => {
        const handle = await openFile(path, flags)
        return {
          write: async (buffer: Uint8Array, offset: number, length: number) => {
            activeWrites += 1
            maxActiveWrites = Math.max(maxActiveWrites, activeWrites)
            events.push('write:start')
            await new Promise((resolve) => setTimeout(resolve, 1))
            const result = await handle.write(buffer, offset, length)
            events.push('write:end')
            activeWrites -= 1
            return result
          },
          sync: async () => {
            events.push('sync')
            await handle.sync()
          },
          close: async () => {
            events.push('close')
            await handle.close()
          },
        }
      },
    }

    const total = 30
    await Promise.all(
      Array.from({ length: total }, (_unused, index) =>
        appendShutdownFailureLog(logPath, makeEntry({ reason: `reason-${index}` }), {
          dependencies,
        }),
      ),
    )

    expect(maxActiveWrites).toBe(1)
    expect(events).toHaveLength(total * 4)
    for (let index = 0; index < events.length; index += 4) {
      expect(events.slice(index, index + 4)).toEqual([
        'write:start',
        'write:end',
        'sync',
        'close',
      ])
    }

    const entries = await readShutdownFailureLog(logPath, total)
    expect(entries).toHaveLength(total)
    expect(new Set(entries.map((entry) => entry.reason)).size).toBe(total)
  })

  it('rejects when FileHandle.sync fails and still closes the handle', async () => {
    const events: string[] = []
    const dependencies = {
      open: async (path: string, flags: 'a' | 'w') => {
        const handle = await openFile(path, flags)
        return {
          write: async (buffer: Uint8Array, offset: number, length: number) => {
            events.push('write')
            return handle.write(buffer, offset, length)
          },
          sync: async () => {
            events.push('sync')
            throw new Error('sync failed')
          },
          close: async () => {
            events.push('close')
            await handle.close()
          },
        }
      },
    }

    await expect(
      appendShutdownFailureLog(logPath, makeEntry(), { dependencies }),
    ).rejects.toThrow('sync failed')
    expect(events).toEqual(['write', 'sync', 'close'])
  })

  it('reads valid records newest first and reports whether any valid record exists', async () => {
    expect(await hasShutdownFailureLog(logPath)).toBe(false)

    const older = makeEntry({ ts: '2026-12-20T00:00:00.000Z', reason: 'older' })
    const newer = makeEntry({ ts: '2026-12-21T00:00:00.000Z', reason: 'newer' })
    await mkdir(dirname(logPath), { recursive: true })
    await writeFile(
      logPath,
      [
        '{broken',
        JSON.stringify({ ...older, origin: 'legacy' }),
        JSON.stringify(older),
        '',
        JSON.stringify(newer),
        '[]',
        '',
      ].join('\n'),
      'utf8',
    )

    expect(await hasShutdownFailureLog(logPath)).toBe(true)
    expect(await readShutdownFailureLog(logPath)).toEqual([newer, older])
    expect(await readShutdownFailureLog(logPath, 1)).toEqual([newer])
  })

  it('drops entries older than the retention window on the next append', async () => {
    const stale = makeEntry({
      ts: new Date(Date.now() - (SHUTDOWN_FAILURE_MAX_AGE_DAYS + 1) * 86_400_000).toISOString(),
      reason: 'stale',
    })
    const fresh = makeEntry({ ts: new Date().toISOString(), reason: 'fresh' })
    await writeRaw([stale, fresh])

    await appendShutdownFailureLog(
      logPath,
      makeEntry({ ts: new Date().toISOString(), reason: 'newest' }),
    )

    expect((await readShutdownFailureLog(logPath, 10)).map((entry) => entry.reason)).toEqual([
      'newest',
      'fresh',
    ])
  })

  it('prunes expired entries when the log is opened without a new append', async () => {
    const stale = makeEntry({
      ts: new Date(Date.now() - (SHUTDOWN_FAILURE_MAX_AGE_DAYS + 1) * 86_400_000).toISOString(),
      reason: 'stale',
    })
    const fresh = makeEntry({
      ts: new Date().toISOString(),
      reason: 'fresh',
    })
    await writeRaw([stale, fresh])

    await pruneShutdownFailureLog(logPath)

    expect((await readShutdownFailureLog(logPath, 10)).map((entry) => entry.reason)).toEqual([
      'fresh',
    ])
  })

  it(
    'atomically rotates to the newest 2000 entries',
    { timeout: 30_000 },
    async () => {
      const now = Date.now()
      const entries = Array.from({ length: SHUTDOWN_FAILURE_MAX_ENTRIES + 5 }, (_unused, index) =>
        makeEntry({
          ts: new Date(now + index).toISOString(),
          reason: `old-${index}`,
        }),
      )
      await writeRaw(entries)
      const renameSpy = vi.fn((from: string, to: string) => rename(from, to))

      await appendShutdownFailureLog(
        logPath,
        makeEntry({ ts: new Date(now + 10_000).toISOString(), reason: 'newest' }),
        { dependencies: { rename: renameSpy } },
      )

      expect(renameSpy).toHaveBeenCalledWith(`${logPath}.tmp`, logPath)
      const stored = await readShutdownFailureLog(logPath, SHUTDOWN_FAILURE_MAX_ENTRIES + 10)
      expect(stored).toHaveLength(SHUTDOWN_FAILURE_MAX_ENTRIES)
      expect(stored[0]?.reason).toBe('newest')
      expect(stored.at(-1)?.reason).toBe('old-6')
      expect(stored.some((entry) => entry.reason === 'old-5')).toBe(false)
      await expect(readFile(`${logPath}.tmp`, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' })
    },
  )

  it('keeps the newly appended record and logs to console when rotation fails', async () => {
    const stale = makeEntry({
      ts: new Date(Date.now() - (SHUTDOWN_FAILURE_MAX_AGE_DAYS + 2) * 86_400_000).toISOString(),
      reason: 'stale',
    })
    await writeRaw([stale])
    const consoleError = vi.fn()

    await expect(
      appendShutdownFailureLog(
        logPath,
        makeEntry({ ts: new Date().toISOString(), reason: 'must-remain' }),
        {
          dependencies: {
            rename: async () => {
              throw new Error('rename denied')
            },
            consoleError,
          },
        },
      ),
    ).resolves.toBeUndefined()

    const raw = await readFile(logPath, 'utf8')
    expect(raw).toContain('must-remain')
    expect(consoleError).toHaveBeenCalledWith(
      expect.stringContaining('关机失败日志轮转失败'),
      expect.objectContaining({ message: 'rename denied' }),
    )
  })
})
