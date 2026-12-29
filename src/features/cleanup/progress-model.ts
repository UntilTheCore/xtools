/**
 * 文件清理的进度计算纯逻辑（渲染进程与测试共用）。
 *
 * 删除前不再统计总量，进度统一按目标项数计算：已完成目标数 / 总目标数。
 * 封顶 100：删除期间目标数不会变，百分比单调递增。
 */

export function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.max(0, Math.min(100, Math.round(value)))
}

/** 按目标项数计算完成百分比（0–100）。 */
export function targetProgress(finishedTargets: number, totalTargets: number): number {
  if (!Number.isFinite(finishedTargets) || !Number.isFinite(totalTargets) || totalTargets <= 0) {
    return 0
  }
  return clampPercent((finishedTargets / totalTargets) * 100)
}

/** 进度条宽度：百分比 → CSS 宽度文本。 */
export function progressWidth(percent: number): string {
  return `${clampPercent(percent)}%`
}
