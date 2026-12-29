import { describe, expect, it } from 'vitest'
import { formatBytes, formatCount } from './format'

describe('formatBytes', () => {
  it('keeps bytes as integers', () => {
    expect(formatBytes(0)).toBe('0 B')
    expect(formatBytes(512)).toBe('512 B')
  })

  it('scales to KB / MB / GB', () => {
    expect(formatBytes(1024)).toBe('1.00 KB')
    expect(formatBytes(1536)).toBe('1.50 KB')
    expect(formatBytes(20 * 1024 ** 3)).toBe('20.0 GB')
  })

  it('falls back to 0 B for non-finite input', () => {
    expect(formatBytes(Number.NaN)).toBe('0 B')
  })
})

describe('formatCount', () => {
  it('groups thousands', () => {
    expect(formatCount(0)).toBe('0')
    expect(formatCount(1234567)).toBe('1,234,567')
  })
})
