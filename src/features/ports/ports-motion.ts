/**
 * 动效参数：时长取自 `src/styles/tokens.css` 的 `--xt-duration-*`（120 / 200 / 320ms），
 * 系统开启"减少动态效果"时全部归零（token 本身已归零，这里再兜底一次）。
 */
import { useMemo } from 'react'
import { useReducedMotion } from 'motion/react'

export type DurationToken = 'fast' | 'base' | 'slow'

const FALLBACK_SECONDS: Record<DurationToken, number> = {
  fast: 0.12,
  base: 0.2,
  slow: 0.32,
}

/** 把 CSS 时长（`120ms` / `0ms`）转成秒；无法解析时回退到默认值 */
export function parseDurationSeconds(raw: string, fallbackSeconds: number): number {
  const ms = Number.parseFloat(raw.trim())
  if (!Number.isFinite(ms) || ms < 0) return fallbackSeconds
  return ms / 1000
}

function readToken(token: DurationToken): number {
  if (typeof document === 'undefined') return FALLBACK_SECONDS[token]
  const raw = getComputedStyle(document.documentElement).getPropertyValue(`--xt-duration-${token}`)
  return parseDurationSeconds(raw, FALLBACK_SECONDS[token])
}

export interface PortsMotion {
  /** 系统是否开启"减少动态效果" */
  reduced: boolean
  /** 单位：秒 */
  fast: number
  base: number
  slow: number
  ease: 'easeOut'
}

export function usePortsMotion(): PortsMotion {
  const reduced = useReducedMotion() ?? false

  return useMemo<PortsMotion>(() => {
    if (reduced) return { reduced, fast: 0, base: 0, slow: 0, ease: 'easeOut' }
    return {
      reduced,
      fast: readToken('fast'),
      base: readToken('base'),
      slow: readToken('slow'),
      ease: 'easeOut',
    }
  }, [reduced])
}
