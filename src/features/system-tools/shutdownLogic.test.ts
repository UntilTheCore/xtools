import { describe, expect, it } from 'vitest'
import { formatRemaining, formatRemainingText } from '@shared/shutdown-format'
import {
  FAILURE_LOG_FEEDBACK_MESSAGES,
  buildImmediateShutdownRequest,
  failureLogFeedback,
  failureNoticeMessage,
  formatClockTime,
  formatTargetTime,
  normalizeClockTime,
  presetTargetAt,
  resolveClockTarget,
  shouldShowFailureNotice,
} from './shutdownLogic'

/** 2026-12-15 起的本地时间戳 */
const at = (day: number, hours: number, minutes: number, seconds = 0): number =>
  new Date(2026, 11, day, hours, minutes, seconds, 0).getTime()

describe('resolveClockTarget', () => {
  it('未到的时刻按今天计算', () => {
    expect(resolveClockTarget('23:30', at(15, 23, 0))).toEqual({
      at: at(15, 23, 30),
      nextDay: false,
    })
  })

  it('已过的时刻顺延到明天', () => {
    expect(resolveClockTarget('08:00', at(15, 23, 50))).toEqual({
      at: at(16, 8, 0),
      nextDay: true,
    })
  })

  it('当前分钟已经开始时按明天计算', () => {
    expect(resolveClockTarget('23:00', at(15, 23, 0, 30))).toEqual({
      at: at(16, 23, 0),
      nextDay: true,
    })
  })

  it('生成整分钟时间戳', () => {
    expect(resolveClockTarget('08:05', at(15, 7, 0))).toEqual({
      at: at(15, 8, 5),
      nextDay: false,
    })
  })

  it('非法格式返回 null', () => {
    expect(resolveClockTarget('', at(15, 8, 0))).toBeNull()
    expect(resolveClockTarget('25:00', at(15, 8, 0))).toBeNull()
    expect(resolveClockTarget('08:60', at(15, 8, 0))).toBeNull()
    expect(resolveClockTarget('08:05:30', at(15, 8, 0))).toBeNull()
  })

  it('非五分钟刻度会向上规整后计算目标时刻', () => {
    expect(resolveClockTarget('08:03', at(15, 7, 0))).toEqual({
      at: at(15, 8, 5),
      nextDay: false,
    })
    expect(resolveClockTarget('08:59', at(15, 7, 0))).toEqual({
      at: at(15, 9, 0),
      nextDay: false,
    })
  })

  it('跨午夜规整后按明天计算', () => {
    expect(resolveClockTarget('23:58', at(15, 23, 50))).toEqual({
      at: at(16, 0, 0),
      nextDay: true,
    })
  })
})

describe('normalizeClockTime', () => {
  it('五分钟刻度保持不变', () => {
    expect(normalizeClockTime('00:00')).toBe('00:00')
    expect(normalizeClockTime('08:05')).toBe('08:05')
    expect(normalizeClockTime('23:55')).toBe('23:55')
  })

  it('非五分钟刻度向上规整', () => {
    expect(normalizeClockTime('08:01')).toBe('08:05')
    expect(normalizeClockTime('08:04')).toBe('08:05')
    expect(normalizeClockTime('08:06')).toBe('08:10')
  })

  it('跨小时和午夜时进位', () => {
    expect(normalizeClockTime('08:56')).toBe('09:00')
    expect(normalizeClockTime('23:58')).toBe('00:00')
  })

  it('空值和非法时间返回 null', () => {
    expect(normalizeClockTime('')).toBeNull()
    expect(normalizeClockTime('25:00')).toBeNull()
    expect(normalizeClockTime('08:60')).toBeNull()
  })
})

describe('presetTargetAt', () => {
  it('向上对齐到整分钟，且不早于所选分钟数', () => {
    const now = at(15, 23, 59, 30)
    const target = presetTargetAt(now, 30)

    expect(target).toBe(at(16, 0, 30))
    expect(target).toBeGreaterThanOrEqual(now + 30 * 60_000)
  })

  it('已经位于五分钟刻度时保持不变', () => {
    expect(presetTargetAt(at(15, 10, 15), 30)).toBe(at(15, 10, 45))
  })

  it('整分钟但不在五分钟刻度时继续向上对齐', () => {
    expect(presetTargetAt(at(15, 10, 16), 30)).toBe(at(15, 10, 50))
  })
})

describe('formatClockTime', () => {
  it('只显示 HH:mm', () => {
    expect(formatClockTime(at(15, 8, 5, 30))).toBe('08:05')
  })
})

describe('formatTargetTime', () => {
  it('当天与次日分别标注今天 / 明天', () => {
    expect(formatTargetTime(at(15, 23, 30), at(15, 8, 0))).toBe('今天 23:30')
    expect(formatTargetTime(at(16, 8, 0), at(15, 23, 50))).toBe('明天 08:00')
  })

  it('旧的非整分钟任务保留秒', () => {
    expect(formatTargetTime(at(15, 23, 32, 45), at(15, 8, 0))).toBe('今天 23:32:45')
  })
})

describe('formatRemaining', () => {
  it('不足一小时只显示分秒', () => {
    expect(formatRemaining(29 * 60_000)).toBe('29:00')
    expect(formatRemaining(9_500)).toBe('00:10')
  })

  it('超过一小时显示时分秒', () => {
    expect(formatRemaining(90 * 60_000)).toBe('01:30:00')
  })

  it('负数按 0 处理', () => {
    expect(formatRemaining(-5_000)).toBe('00:00')
  })
})

describe('formatRemainingText', () => {
  it('按量级给出粗粒度文案', () => {
    expect(formatRemainingText(45_000)).toBe('45 秒')
    expect(formatRemainingText(29 * 60_000)).toBe('29 分钟')
    expect(formatRemainingText(90 * 60_000)).toBe('1 小时 30 分')
    expect(formatRemainingText(2 * 3_600_000)).toBe('2 小时')
  })
})

describe('failureNoticeMessage', () => {
  it('按失败类型给出精确提示文案', () => {
    expect(failureNoticeMessage('shutdown-failed')).toBe('关机失败，请查看日志')
    expect(failureNoticeMessage('log-write-failed')).toBe('关机失败，且日志写入失败')
  })
})

describe('shouldShowFailureNotice', () => {
  it('已关闭的同一 id 不再显示，新 id 仍显示', () => {
    const dismissedIds = new Set([1])
    expect(shouldShowFailureNotice({ id: 1, kind: 'shutdown-failed' }, dismissedIds)).toBe(false)
    expect(shouldShowFailureNotice({ id: 2, kind: 'shutdown-failed' }, dismissedIds)).toBe(true)
    expect(shouldShowFailureNotice(null, dismissedIds)).toBe(false)
  })
})

describe('buildImmediateShutdownRequest', () => {
  it('Windows 仅传递本次确认的开关值', () => {
    expect(buildImmediateShutdownRequest(true, true)).toEqual({ force: true })
    expect(buildImmediateShutdownRequest(false, true)).toEqual({ force: false })
  })

  it('其他平台始终传递 false', () => {
    expect(buildImmediateShutdownRequest(true, false)).toEqual({ force: false })
    expect(buildImmediateShutdownRequest(false, false)).toEqual({ force: false })
  })
})

describe('failureLogFeedback', () => {
  it('opened 与 revealed 不显示额外消息', () => {
    expect(failureLogFeedback('opened')).toBeNull()
    expect(failureLogFeedback('revealed')).toBeNull()
  })

  it('empty 与 IPC 异常给出就地反馈', () => {
    expect(failureLogFeedback('empty')).toBe('empty')
    expect(failureLogFeedback('failed')).toBe('error')
    expect(failureLogFeedback('error')).toBe('error')
    expect(FAILURE_LOG_FEEDBACK_MESSAGES.empty).toBe('暂无日志')
    expect(FAILURE_LOG_FEEDBACK_MESSAGES.error).toBe('无法打开日志')
  })
})
