import { describe, expect, it } from 'vitest'
import type { AuditEntry } from '@shared/audit-ipc'
import {
  AUDIT_READ_LIMIT,
  auditResultLabel,
  formatAuditPermanent,
  formatAuditSize,
  formatAuditTime,
  sortNewestFirst,
  toAuditRows,
} from './auditFormat'

function entry(overrides: Partial<AuditEntry> = {}): AuditEntry {
  return {
    ts: '2026-12-07T09:16:01.000Z',
    type: 'delete',
    target: 'D:\\work\\app\\node_modules',
    result: 'success',
    permanent: true,
    ...overrides,
  }
}

describe('audit labels', () => {
  it('maps results to Chinese labels', () => {
    expect(auditResultLabel('success')).toBe('成功')
    expect(auditResultLabel('partial')).toBe('部分完成')
    expect(auditResultLabel('failed')).toBe('失败')
    expect(auditResultLabel('cancelled')).toBe('已取消')
  })

  it('falls back for unknown results', () => {
    expect(auditResultLabel('unknown' as AuditEntry['result'])).toBe('未知')
  })

  it('reads the newest entries with a bounded limit', () => {
    expect(AUDIT_READ_LIMIT).toBe(200)
  })
})

describe('formatAuditTime', () => {
  it('formats an ISO timestamp as local date and time', () => {
    expect(formatAuditTime('2026-12-07T09:16:01.000Z')).toMatch(
      /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/,
    )
  })

  it('keeps unparsable timestamps and uses a dash for empty input', () => {
    expect(formatAuditTime('not-a-date')).toBe('not-a-date')
    expect(formatAuditTime('')).toBe('—')
  })
})

describe('formatAuditPermanent', () => {
  it('reports the delete mode', () => {
    expect(formatAuditPermanent(entry({ permanent: true }))).toBe('永久')
    expect(formatAuditPermanent(entry({ permanent: false }))).toBe('回收站')
    expect(formatAuditPermanent(entry({ permanent: undefined }))).toBe('回收站')
  })
})

describe('formatAuditSize', () => {
  it('formats the freed bytes as a human readable size', () => {
    expect(formatAuditSize(entry({ detail: { freedBytes: 1024 } }))).toBe('1.00 KB')
    expect(formatAuditSize(entry({ detail: { freedBytes: 0 } }))).toBe('0 B')
  })

  it('falls back to a dash when the size is missing or invalid', () => {
    expect(formatAuditSize(entry())).toBe('—')
    expect(formatAuditSize(entry({ detail: {} }))).toBe('—')
    expect(formatAuditSize(entry({ detail: { freedBytes: Number.NaN } }))).toBe('—')
  })
})

describe('sortNewestFirst', () => {
  it('orders entries from newest to oldest', () => {
    const older = entry({ ts: '2026-12-01T00:00:00.000Z', target: 'older' })
    const newer = entry({ ts: '2026-12-05T00:00:00.000Z', target: 'newer' })
    expect(sortNewestFirst([older, newer]).map((item) => item.target)).toEqual(['newer', 'older'])
  })

  it('keeps the original order for equal timestamps and puts invalid ones last', () => {
    const first = entry({ target: 'first' })
    const second = entry({ target: 'second' })
    const broken = entry({ ts: 'oops', target: 'broken' })
    expect(sortNewestFirst([first, second, broken]).map((item) => item.target)).toEqual([
      'first',
      'second',
      'broken',
    ])
  })

  it('does not mutate the input', () => {
    const entries = [
      entry({ ts: '2026-12-01T00:00:00.000Z' }),
      entry({ ts: '2026-12-05T00:00:00.000Z' }),
    ]
    const snapshot = [...entries]
    sortNewestFirst(entries)
    expect(entries).toEqual(snapshot)
  })
})

describe('toAuditRows', () => {
  it('maps entries to rows sorted newest first with unique keys', () => {
    const rows = toAuditRows([
      entry({
        ts: '2026-12-01T00:00:00.000Z',
        target: 'older',
        result: 'failed',
      }),
      entry({ ts: '2026-12-05T00:00:00.000Z', target: 'newer', result: 'partial' }),
    ])

    expect(rows.map((row) => row.target)).toEqual(['newer', 'older'])
    expect(rows[0]).toMatchObject({
      resultLabel: '部分完成',
      permanent: '永久',
    })
    expect(rows[1]).toMatchObject({
      resultLabel: '失败',
      permanent: '永久',
    })
    expect(new Set(rows.map((row) => row.key)).size).toBe(2)
  })

  it('returns an empty list for no entries', () => {
    expect(toAuditRows([])).toEqual([])
  })

  it('carries the formatted size into the row', () => {
    const rows = toAuditRows([
      entry({ detail: { freedBytes: 2048 } }),
      entry({ ts: '2026-12-01T00:00:00.000Z', target: 'older' }),
    ])

    expect(rows[0]?.size).toBe('2.00 KB')
    expect(rows[1]?.size).toBe('—')
  })
})
