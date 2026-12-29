import { useLayoutEffect, useRef } from 'react'
import { gsap } from 'gsap'
import { cn } from '@/lib/utils'

/** 进度前沿的推进时长（秒）：进度事件到达时平滑推进，而不是跳变。 */
const FRONT_DURATION = 0.22
/** 波纹环的数量与单圈扩散时长（秒） */
const RING_COUNT = 3
const RING_DURATION = 0.9
/** 波纹环最大放大倍数 */
const RING_SCALE = 2.4

export interface RippleProgressProps {
  /** 已处理百分比（0–100） */
  percent: number
  /** 是否处于处理中：处理中才有波纹环，完成或失败后静止 */
  active: boolean
  /** 减少动态效果：不做补间与波纹扩散，只保留静态填充 */
  reducedMotion?: boolean
  className?: string
  'aria-label'?: string
}

/**
 * 从左向右推进的水波纹进度条。
 *
 * 结构：
 * - 轨道（bg-surface-muted）
 * - 填充层：宽度 = percent，由左至右的强调色渐变，表示"已处理"
 * - 前沿：填充层右端的一个亮点，周围扩散 RING_COUNT 圈波纹环
 *
 * 动效由 gsap 驱动：
 * - 进度变化时用补间把填充宽度与前沿推到新的百分比（0.22s power2.out）
 * - 处理中时每圈波纹环各自循环：放大 + 淡出，错峰出发
 * - 不在处理中或减少动态效果时停止循环并隐藏波纹环
 */
export function RippleProgress({
  percent,
  active,
  reducedMotion = false,
  className,
  'aria-label': ariaLabel,
}: RippleProgressProps) {
  const rootRef = useRef<HTMLDivElement>(null)
  const fillRef = useRef<HTMLDivElement>(null)
  const frontRef = useRef<HTMLDivElement>(null)
  const ringsRef = useRef<HTMLDivElement>(null)
  const valueRef = useRef(percent)
  const fillTween = useRef<gsap.core.Tween | null>(null)
  const ringTweens = useRef<gsap.core.Tween[]>([])

  // 进度变化：补间推进填充宽度与前沿位置
  useLayoutEffect(() => {
    const fill = fillRef.current
    const front = frontRef.current
    if (!fill || !front) return

    const apply = (value: number) => {
      fill.style.width = `${value}%`
      front.style.left = `${value}%`
    }

    fillTween.current?.kill()
    fillTween.current = null

    if (reducedMotion || valueRef.current === percent) {
      apply(percent)
      valueRef.current = percent
      return
    }

    const state = { value: valueRef.current }
    valueRef.current = percent
    fillTween.current = gsap.to(state, {
      value: percent,
      duration: FRONT_DURATION,
      ease: 'power2.out',
      onUpdate: () => apply(state.value),
      onComplete: () => apply(percent),
    })
    return () => {
      fillTween.current?.kill()
      fillTween.current = null
    }
  }, [percent, reducedMotion])

  // 波纹环：处理中循环扩散，否则停止并隐藏
  useLayoutEffect(() => {
    const rings = ringsRef.current
    if (!rings) return
    const children = Array.from(rings.children) as HTMLElement[]

    for (const tween of ringTweens.current) tween.kill()
    ringTweens.current = []

    if (reducedMotion || !active || children.length === 0) {
      gsap.set(children, { opacity: 0, scale: 1 })
      return
    }

    children.forEach((ring, index) => {
      gsap.set(ring, { scale: 1, opacity: 0 })
      const tween = gsap.fromTo(
        ring,
        { scale: 1, opacity: 0.55 },
        {
          scale: RING_SCALE,
          opacity: 0,
          duration: RING_DURATION,
          ease: 'power1.out',
          repeat: -1,
          delay: (index * RING_DURATION) / children.length,
          repeatDelay: (RING_DURATION * (children.length - 1)) / children.length,
        },
      )
      ringTweens.current.push(tween)
    })

    return () => {
      for (const tween of ringTweens.current) tween.kill()
      ringTweens.current = []
    }
  }, [active, reducedMotion])

  return (
    <div
      ref={rootRef}
      role="progressbar"
      aria-label={ariaLabel}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(percent)}
      data-testid="ripple-progress"
      data-active={active ? 'true' : 'false'}
      className={cn('relative h-2 w-full overflow-hidden rounded-full bg-surface-muted', className)}
    >
      <div
        ref={fillRef}
        className="h-full rounded-full bg-gradient-to-r from-accent/20 via-accent/35 to-accent/60"
        style={{ width: `${percent}%` }}
      />
      <div
        ref={frontRef}
        className="pointer-events-none absolute top-1/2 z-10 -translate-x-1/2 -translate-y-1/2"
        style={{ left: `${percent}%` }}
        aria-hidden="true"
      >
        <div
          ref={ringsRef}
          className="absolute top-1/2 left-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2"
        >
          {Array.from({ length: RING_COUNT }, (_, index) => (
            <span
              key={index}
              className="absolute inset-0 rounded-full border border-accent/70"
              style={{ opacity: 0 }}
            />
          ))}
        </div>
        {active ? (
          <span className="absolute top-1/2 left-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent shadow-[0_0_8px_var(--xt-accent)]" />
        ) : null}
      </div>
    </div>
  )
}
