import { describe, expect, it } from 'vitest'
import type { SkipCombo } from '@shared/settings-ipc'
import {
  addDirName,
  formatExts,
  parseExts,
  removeCombo,
  removeDirName,
  renameCombo,
  updateComboExts,
  validateThreshold,
} from './settingsLogic'

describe('validateThreshold', () => {
  it('accepts positive integers and trims whitespace', () => {
    expect(validateThreshold('abnormalMaxCount', '500')).toEqual({ ok: true, value: 500 })
    expect(validateThreshold('abnormalMaxSizeGB', ' 20 ')).toEqual({ ok: true, value: 20 })
    expect(validateThreshold('abnormalMaxDepth', '1')).toEqual({ ok: true, value: 1 })
  })

  it('rejects empty and non-integer input', () => {
    expect(validateThreshold('abnormalMaxCount', '').error).toBe('请输入数值')
    expect(validateThreshold('abnormalMaxCount', '   ').error).toBe('请输入数值')
    expect(validateThreshold('abnormalMaxCount', 'abc').error).toBe('请输入正整数')
    expect(validateThreshold('abnormalMaxSizeGB', '1.5').error).toBe('请输入正整数')
    expect(validateThreshold('abnormalMaxSizeGB', '1e3').error).toBe('请输入正整数')
    expect(validateThreshold('abnormalMaxCount', '-3').error).toBe('请输入正整数')
  })

  it('rejects zero and values below 1', () => {
    expect(validateThreshold('abnormalMaxCount', '0')).toEqual({ ok: false, error: '不能小于 1' })
    expect(validateThreshold('abnormalMaxDepth', '0')).toEqual({
      ok: false,
      error: '深度上限不能小于 1',
    })
  })

  it('rejects values beyond the safe integer range', () => {
    expect(validateThreshold('abnormalMaxCount', '9007199254740993').error).toBe('数值过大')
    expect(validateThreshold('abnormalMaxCount', '99999999999999999999').error).toBe('数值过大')
  })
})

describe('addDirName / removeDirName', () => {
  it('trims and appends a new name', () => {
    expect(addDirName(['dist'], '  coverage ')).toEqual({
      ok: true,
      names: ['dist', 'coverage'],
    })
  })

  it('rejects empty names', () => {
    expect(addDirName(['dist'], '   ')).toEqual({
      ok: false,
      names: ['dist'],
      error: '请输入目录名',
    })
  })

  it('rejects duplicates case-insensitively and keeps the original list', () => {
    expect(addDirName(['node_modules'], 'Node_Modules')).toEqual({
      ok: false,
      names: ['node_modules'],
      error: '已存在同名目录名',
    })
  })

  it('removes only the exact name', () => {
    expect(removeDirName(['dist', 'target'], 'dist')).toEqual(['target'])
    expect(removeDirName(['dist'], 'DIST')).toEqual(['dist'])
  })
})

describe('parseExts / formatExts', () => {
  it('splits on commas and whitespace, strips dots and lower-cases', () => {
    expect(parseExts('log, .TMP  map')).toEqual(['log', 'tmp', 'map'])
    expect(parseExts('.d.ts')).toEqual(['d.ts'])
  })

  it('accepts full-width separators and drops empty items', () => {
    expect(parseExts('log，、map;  ;tmp')).toEqual(['log', 'map', 'tmp'])
    expect(parseExts('  , ,  ')).toEqual([])
  })

  it('deduplicates while keeping the first occurrence order', () => {
    expect(parseExts('log .LOG Log tmp')).toEqual(['log', 'tmp'])
  })

  it('formats back to a comma separated string', () => {
    expect(formatExts(['log', 'tmp'])).toBe('log, tmp')
    expect(formatExts([])).toBe('')
  })
})

describe('skip combo editing', () => {
  const combos: SkipCombo[] = [
    { name: '日志', exts: ['log', 'tmp'] },
    { name: '构建产物', exts: ['map'] },
  ]

  it('renames a combo and keeps the other entries untouched', () => {
    const result = renameCombo(combos, 1, '  构建缓存 ')
    expect(result.ok).toBe(true)
    expect(result.combos).toEqual([
      { name: '日志', exts: ['log', 'tmp'] },
      { name: '构建缓存', exts: ['map'] },
    ])
  })

  it('allows renaming a combo to its own current name', () => {
    const result = renameCombo(combos, 0, '日志')
    expect(result.ok).toBe(true)
    expect(result.combos[0].name).toBe('日志')
  })

  it('rejects empty names, duplicates and out-of-range indexes', () => {
    expect(renameCombo(combos, 0, '   ')).toEqual({
      ok: false,
      combos,
      error: '请输入组合名称',
    })
    expect(renameCombo(combos, 0, '构建产物').error).toBe('已存在同名组合')
    expect(renameCombo(combos, 5, 'x').error).toBe('组合不存在')
  })

  it('normalises extensions when editing', () => {
    const result = updateComboExts(combos, 0, ' .LOG , tmp ,, map ')
    expect(result.ok).toBe(true)
    expect(result.combos[0].exts).toEqual(['log', 'tmp', 'map'])
    expect(result.combos[1]).toEqual({ name: '构建产物', exts: ['map'] })
  })

  it('rejects extension lists without any usable entry', () => {
    expect(updateComboExts(combos, 0, ' , . ')).toEqual({
      ok: false,
      combos,
      error: '请至少填写一个后缀',
    })
    expect(updateComboExts(combos, -1, 'log').error).toBe('组合不存在')
  })

  it('removes a combo by index', () => {
    expect(removeCombo(combos, 0)).toEqual([{ name: '构建产物', exts: ['map'] }])
    expect(removeCombo(combos, 9)).toEqual(combos)
  })
})
