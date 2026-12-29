import { describe, expect, it } from 'vitest'
import { defaultPanelState, normalizeExpandMode } from './panelExpand'

describe('normalizeExpandMode', () => {
  it('识别合法值', () => {
    expect(normalizeExpandMode('collapsed')).toBe('collapsed')
    expect(normalizeExpandMode('expanded')).toBe('expanded')
    expect(normalizeExpandMode('first')).toBe('first')
  })

  it('非法值回退为全部关闭', () => {
    expect(normalizeExpandMode('bogus')).toBe('collapsed')
    expect(normalizeExpandMode(undefined)).toBe('collapsed')
  })
})

describe('defaultPanelState', () => {
  it('全部关闭时首个面板收起', () => {
    expect(defaultPanelState('collapsed')).toEqual({ shutdown: false })
  })

  it('全部展开与展开首个在单面板时展开首个', () => {
    expect(defaultPanelState('expanded')).toEqual({ shutdown: true })
    expect(defaultPanelState('first')).toEqual({ shutdown: true })
  })
})
