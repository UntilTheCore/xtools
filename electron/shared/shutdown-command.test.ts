import { describe, expect, it } from 'vitest'
import {
  WINDOWS_ERROR_MACHINE_LOCKED,
  buildWindowsShutdownArgs,
  shouldRetryShutdownWithForce,
} from './shutdown-command'

describe('buildWindowsShutdownArgs', () => {
  it('非强制模式使用 /s /t 0，强制模式追加 /f', () => {
    expect(buildWindowsShutdownArgs(false)).toEqual(['/s', '/t', '0'])
    expect(buildWindowsShutdownArgs(true)).toEqual(['/s', '/t', '0', '/f'])
  })
})

describe('shouldRetryShutdownWithForce', () => {
  it('未开启强制且因锁屏被拒（1271）时需要带 /f 重试', () => {
    expect(shouldRetryShutdownWithForce(false, WINDOWS_ERROR_MACHINE_LOCKED)).toBe(true)
  })

  it('已开启强制、其他退出码或空退出码不重试', () => {
    expect(shouldRetryShutdownWithForce(true, WINDOWS_ERROR_MACHINE_LOCKED)).toBe(false)
    expect(shouldRetryShutdownWithForce(false, 5)).toBe(false)
    expect(shouldRetryShutdownWithForce(false, null)).toBe(false)
    expect(shouldRetryShutdownWithForce(false, 0)).toBe(false)
  })
})
