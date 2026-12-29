import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  AUDIT_MAX_AGE_DAYS,
  AUDIT_MAX_ENTRIES,
  appendAudit,
  auditLogPath,
  clearAudit,
  readAudit,
} from '../auditLog'
import type { AuditEntry } from '../../shared/audit-ipc'

let dir = ''
let logPath = ''

function makeEntry(overrides: Partial<AuditEntry> = {}): AuditEntry {
  return {
    ts: new Date().toISOString(),
    type: 'delete',
    target: 'D:\\work\\app',
    result: 'success',
    ...overrides,
  }
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'xtools-audit-'))
  logPath = auditLogPath(dir)
})

afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

describe('auditLog', () => {
  it('round-trips an appended entry', async () => {
    const entry = makeEntry({
      target: 'D:\\work\\app\\node_modules',
      result: 'partial',
      reason: '部分文件被占用',
      permanent: true,
      detail: { deleted: 12, freedBytes: 1024 },
    })

    await appendAudit(logPath, entry)

    expect(await readAudit(logPath)).toEqual([entry])
  })

  it('returns entries newest first', async () => {
    await appendAudit(logPath, makeEntry({ target: 'first' }))
    await appendAudit(logPath, makeEntry({ target: 'second' }))
    await appendAudit(logPath, makeEntry({ target: 'third' }))

    expect((await readAudit(logPath)).map((entry) => entry.target)).toEqual([
      'third',
      'second',
      'first',
    ])
  })

  it('respects the limit', async () => {
    for (let i = 0; i < 5; i += 1) {
      await appendAudit(logPath, makeEntry({ target: `target-${i}` }))
    }

    expect((await readAudit(logPath, 2)).map((entry) => entry.target)).toEqual([
      'target-4',
      'target-3',
    ])
    expect(await readAudit(logPath)).toHaveLength(5)
  })

  it('skips blank and malformed lines', async () => {
    const older = makeEntry({ target: 'older' })
    const newer = makeEntry({ target: 'newer' })
    const raw = [
      '{ not json',
      '',
      JSON.stringify(older),
      '   ',
      'null',
      '[1, 2]',
      JSON.stringify(newer),
      '',
    ].join('\n')
    await mkdir(dirname(logPath), { recursive: true })
    await writeFile(logPath, raw, 'utf8')

    expect(await readAudit(logPath)).toEqual([newer, older])
  })

  it('ignores legacy kill entries', async () => {
    const legacy = {
      ts: new Date().toISOString(),
      type: 'kill',
      target: 'PID 1234 (node.exe)',
      result: 'success',
    }
    const fresh = makeEntry({ target: 'fresh' })
    await mkdir(dirname(logPath), { recursive: true })
    await writeFile(logPath, `${JSON.stringify(legacy)}\n${JSON.stringify(fresh)}\n`, 'utf8')

    expect(await readAudit(logPath)).toEqual([fresh])
  })

  it(
    'keeps only the newest AUDIT_MAX_ENTRIES entries',
    { timeout: 60_000 },
    async () => {
      const total = AUDIT_MAX_ENTRIES + 5
      const batchSize = 50
      for (let start = 0; start < total; start += batchSize) {
        const end = Math.min(start + batchSize, total)
        await Promise.all(
          Array.from({ length: end - start }, (_unused, offset) =>
            appendAudit(logPath, makeEntry({ target: `target-${start + offset}` })),
          ),
        )
      }

      const entries = await readAudit(logPath, total)
      expect(entries).toHaveLength(AUDIT_MAX_ENTRIES)
      expect(entries[0]?.target).toBe(`target-${total - 1}`)
      expect(entries[AUDIT_MAX_ENTRIES - 1]?.target).toBe('target-5')
      expect(entries.some((entry) => entry.target === 'target-4')).toBe(false)
    },
  )

  it('drops entries older than AUDIT_MAX_AGE_DAYS on the next append', async () => {
    const stale = makeEntry({
      ts: new Date(Date.now() - (AUDIT_MAX_AGE_DAYS + 1) * 24 * 60 * 60 * 1000).toISOString(),
      target: 'stale',
    })
    await appendAudit(logPath, stale)
    await appendAudit(logPath, makeEntry({ target: 'fresh' }))

    expect((await readAudit(logPath)).map((entry) => entry.target)).toEqual(['fresh'])
  })

  it('clears the log', async () => {
    await appendAudit(logPath, makeEntry())
    await clearAudit(logPath)

    expect(await readAudit(logPath)).toEqual([])
  })

  it('does not lose or corrupt lines under concurrent appends', async () => {
    const total = 200
    await Promise.all(
      Array.from({ length: total }, (_unused, i) =>
        appendAudit(logPath, makeEntry({ target: `target-${i}` })),
      ),
    )

    const lines = (await readFile(logPath, 'utf8')).split('\n').filter((line) => line.length > 0)
    expect(lines).toHaveLength(total)
    expect(lines.every((line) => JSON.parse(line) !== null)).toBe(true)

    const targets = (await readAudit(logPath, total)).map((entry) => entry.target)
    expect(new Set(targets).size).toBe(total)
  })
})
