import type { SkipCombo } from '@shared/settings-ipc'

/** 异常路径阈值字段，与 Settings 中的键一一对应。 */
export type ThresholdKey = 'abnormalMaxCount' | 'abnormalMaxSizeGB' | 'abnormalMaxDepth'

export interface ThresholdField {
  key: ThresholdKey
  label: string
  unit: string
  description: string
}

export const THRESHOLD_FIELDS: readonly ThresholdField[] = [
  {
    key: 'abnormalMaxCount',
    label: '匹配数量上限',
    unit: '个',
    description: '命中目录数超过该值时标记为异常',
  },
  {
    key: 'abnormalMaxSizeGB',
    label: '单目录体积上限',
    unit: 'GB',
    description: '目录名过滤不预扫目标内容，此项当前不参与异常判定',
  },
  {
    key: 'abnormalMaxDepth',
    label: '深度上限',
    unit: '层',
    description: '命中目录层级超过该值时标记为异常',
  },
]

export interface ThresholdResult {
  ok: boolean
  value?: number
  error?: string
}

const DIGITS_ONLY = /^\d+$/

/** 阈值校验：必须是不小于 1 的正整数（深度上限同样不小于 1）。 */
export function validateThreshold(key: ThresholdKey, raw: string): ThresholdResult {
  const text = raw.trim()
  if (!text) return { ok: false, error: '请输入数值' }
  if (!DIGITS_ONLY.test(text)) return { ok: false, error: '请输入正整数' }

  const value = Number(text)
  if (!Number.isSafeInteger(value)) return { ok: false, error: '数值过大' }
  if (value < 1) {
    return { ok: false, error: key === 'abnormalMaxDepth' ? '深度上限不能小于 1' : '不能小于 1' }
  }
  return { ok: true, value }
}

// ── 常用移除目录名 ──────────────────────────────────────────────────

export interface DirNamesResult {
  ok: boolean
  names: string[]
  error?: string
}

/** 新增常用目录名：去首尾空白、拒绝空值与重复（目录名匹配不区分大小写，重复项同样拒绝）。 */
export function addDirName(names: readonly string[], raw: string): DirNamesResult {
  const name = raw.trim()
  if (!name) return { ok: false, names: [...names], error: '请输入目录名' }
  if (names.some((existing) => existing.toLowerCase() === name.toLowerCase())) {
    return { ok: false, names: [...names], error: '已存在同名目录名' }
  }
  return { ok: true, names: [...names, name] }
}

export function removeDirName(names: readonly string[], name: string): string[] {
  return names.filter((existing) => existing !== name)
}

// ── 常用跳过组合 ────────────────────────────────────────────────────

const EXT_SEPARATORS = /[\s,，、;；]+/

/** 解析后缀输入：逗号 / 空格分隔，去掉前导点、统一小写、去重并丢弃空项。 */
export function parseExts(raw: string): string[] {
  const seen = new Set<string>()
  const exts: string[] = []
  for (const part of raw.split(EXT_SEPARATORS)) {
    const ext = part.replace(/^\.+/, '').toLowerCase()
    if (!ext || seen.has(ext)) continue
    seen.add(ext)
    exts.push(ext)
  }
  return exts
}

/** 后缀数组转回可编辑的文本形式。 */
export function formatExts(exts: readonly string[]): string {
  return exts.join(', ')
}

export interface ComboResult {
  ok: boolean
  combos: SkipCombo[]
  error?: string
}

type NameResult = { ok: true; name: string } | { ok: false; error: string }
type ExtsResult = { ok: true; exts: string[] } | { ok: false; error: string }

function resolveComboName(
  combos: readonly SkipCombo[],
  raw: string,
  selfIndex: number,
): NameResult {
  const name = raw.trim()
  if (!name) return { ok: false, error: '请输入组合名称' }
  const duplicated = combos.some(
    (combo, index) => index !== selfIndex && combo.name.toLowerCase() === name.toLowerCase(),
  )
  if (duplicated) return { ok: false, error: '已存在同名组合' }
  return { ok: true, name }
}

function resolveComboExts(raw: string): ExtsResult {
  const exts = parseExts(raw)
  if (exts.length === 0) return { ok: false, error: '请至少填写一个后缀' }
  return { ok: true, exts }
}

function inRange(combos: readonly SkipCombo[], index: number): boolean {
  return Number.isInteger(index) && index >= 0 && index < combos.length
}

export function renameCombo(
  combos: readonly SkipCombo[],
  index: number,
  rawName: string,
): ComboResult {
  if (!inRange(combos, index)) return { ok: false, combos: [...combos], error: '组合不存在' }

  const name = resolveComboName(combos, rawName, index)
  if (!name.ok) return { ok: false, combos: [...combos], error: name.error }

  return {
    ok: true,
    combos: combos.map((combo, i) => (i === index ? { ...combo, name: name.name } : combo)),
  }
}

export function updateComboExts(
  combos: readonly SkipCombo[],
  index: number,
  rawExts: string,
): ComboResult {
  if (!inRange(combos, index)) return { ok: false, combos: [...combos], error: '组合不存在' }

  const exts = resolveComboExts(rawExts)
  if (!exts.ok) return { ok: false, combos: [...combos], error: exts.error }

  return {
    ok: true,
    combos: combos.map((combo, i) => (i === index ? { ...combo, exts: exts.exts } : combo)),
  }
}

export function removeCombo(combos: readonly SkipCombo[], index: number): SkipCombo[] {
  return combos.filter((_, i) => i !== index)
}
