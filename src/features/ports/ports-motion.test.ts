import { describe, expect, it } from 'vitest'
import { parseDurationSeconds } from './ports-motion'

describe('parseDurationSeconds', () => {
  it('converts token durations to seconds', () => {
    expect(parseDurationSeconds('120ms', 9)).toBe(0.12)
    expect(parseDurationSeconds('200ms', 9)).toBe(0.2)
    expect(parseDurationSeconds(' 320ms ', 9)).toBe(0.32)
  })

  it('keeps the reduced-motion zero duration', () => {
    expect(parseDurationSeconds('0ms', 9)).toBe(0)
  })

  it('falls back when the value is missing or not a duration', () => {
    expect(parseDurationSeconds('', 0.2)).toBe(0.2)
    expect(parseDurationSeconds('auto', 0.2)).toBe(0.2)
    expect(parseDurationSeconds('-120ms', 0.2)).toBe(0.2)
  })
})
