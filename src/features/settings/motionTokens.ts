import { useReducedMotion } from 'motion/react'

/** 与 src/styles/tokens.css 的时长 token 保持一致（Motion 以秒为单位）。 */
export const MOTION_DURATION = {
  fast: 0.12,
  base: 0.2,
  slow: 0.32,
} as const

/** 缓动统一 ease-out。 */
export const MOTION_EASE: [number, number, number, number] = [0, 0, 0.58, 1]

/** 列表项进出场：系统开启「减少动态效果」时只做透明度变化且不位移。 */
export function useListItemMotion() {
  const reduced = useReducedMotion() === true
  return {
    initial: reduced ? { opacity: 0 } : { opacity: 0, y: -4 },
    animate: { opacity: 1, y: 0 },
    exit: reduced ? { opacity: 0 } : { opacity: 0, y: 4 },
    transition: { duration: reduced ? 0 : MOTION_DURATION.base, ease: MOTION_EASE },
  }
}

/** 对话框内容入场。 */
export function useDialogMotion() {
  const reduced = useReducedMotion() === true
  return {
    initial: reduced ? { opacity: 0 } : { opacity: 0, y: 4 },
    animate: { opacity: 1, y: 0 },
    transition: { duration: reduced ? 0 : MOTION_DURATION.slow, ease: MOTION_EASE },
  }
}
