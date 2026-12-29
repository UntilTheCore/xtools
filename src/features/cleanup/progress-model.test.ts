import { describe, expect, it } from 'vitest'
import { clampPercent, progressWidth, targetProgress } from './progress-model'

describe('targetProgress', () => {
  it('按目标项数计算完成百分比', () => {
    expect(targetProgress(0, 4)).toBe(0)
    expect(targetProgress(1, 4)).toBe(25)
    expect(targetProgress(3, 4)).toBe(75)
    expect(targetProgress(4, 4)).toBe(100)
  })

  it('封顶 100 且非法值归零', () => {
    expect(targetProgress(9, 4)).toBe(100)
    expect(targetProgress(0, 0)).toBe(0)
    expect(targetProgress(Number.NaN, 4)).toBe(0)
    expect(targetProgress(1, Number.NaN)).toBe(0)
  })
})

describe('clampPercent', () => {
  it('把百分比限制在 0–100', () => {
    expect(clampPercent(-10)).toBe(0)
    expect(clampPercent(150)).toBe(100)
    expect(clampPercent(37.6)).toBe(38)
    expect(clampPercent(Number.NaN)).toBe(0)
  })
})

describe('progressWidth', () => {
  it('输出 CSS 宽度文本', () => {
    expect(progressWidth(0)).toBe('0%')
    expect(progressWidth(37.6)).toBe('38%')
    expect(progressWidth(120)).toBe('100%')
    expect(progressWidth(Number.NaN)).toBe('0%')
  })
})
