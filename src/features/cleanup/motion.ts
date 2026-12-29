/** 动效时长（秒），与 src/styles/tokens.css 的 --xt-duration-* 保持一致。 */
export const DURATION = {
  fast: 0.12,
  base: 0.2,
  slow: 0.32,
} as const

/** 开启"减少动态效果"时动效时长归零。 */
export function duration(reduced: boolean, value: number): number {
  return reduced ? 0 : value
}

/** 列表项进出场：淡入 + 轻微位移，缓动统一 ease-out。 */
export function listItemMotion(reduced: boolean) {
  return {
    initial: reduced ? { opacity: 1 } : { opacity: 0, y: 4 },
    animate: { opacity: 1, y: 0 },
    exit: reduced ? { opacity: 0 } : { opacity: 0, y: -4 },
    transition: { duration: duration(reduced, DURATION.base), ease: 'easeOut' as const },
  }
}

/** 状态切换：仅淡入，用于执行态与结果区的状态变化。 */
export function fadeMotion(reduced: boolean) {
  return {
    initial: reduced ? { opacity: 1 } : { opacity: 0 },
    animate: { opacity: 1 },
    exit: reduced ? { opacity: 0 } : { opacity: 0 },
    transition: { duration: duration(reduced, DURATION.fast), ease: 'easeOut' as const },
  }
}
