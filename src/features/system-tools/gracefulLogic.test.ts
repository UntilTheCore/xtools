import { describe, expect, it } from 'vitest'
import type { GracefulProgramItem, GracefulState } from '@shared/graceful-ipc'
import {
  activeGracefulPrograms,
  describeExecutingGraceful,
  filterProgramsByPlatform,
  gracefulEnabledLabel,
  summarizeGracefulShutdown,
} from './gracefulLogic'

const VMWARE: GracefulProgramItem = {
  id: 'vmware-workstation',
  name: 'VMware Workstation',
  description: '关机前挂起所有正在运行的虚拟机',
  actionLabel: '挂起 VMware 虚拟机',
  platforms: ['win32'],
  supported: true,
  available: true,
  unavailableReason: null,
  iconDataUrl: null,
}

function makeState(overrides: Partial<GracefulState> = {}): GracefulState {
  return {
    enabled: true,
    programs: { 'vmware-workstation': true },
    items: [VMWARE],
    ...overrides,
  }
}

describe('filterProgramsByPlatform', () => {
  it('全部返回完整清单，按平台筛选只保留支持该平台的程序', () => {
    const items = [VMWARE]
    expect(filterProgramsByPlatform(items, 'all')).toEqual(items)
    expect(filterProgramsByPlatform(items, 'win32')).toEqual(items)
    expect(filterProgramsByPlatform(items, 'darwin')).toEqual([])
  })
})

describe('activeGracefulPrograms', () => {
  it('总开关关闭、程序关闭或程序不可用时都不生效', () => {
    expect(activeGracefulPrograms(null)).toEqual([])
    expect(activeGracefulPrograms(makeState({ enabled: false }))).toEqual([])
    expect(
      activeGracefulPrograms(makeState({ programs: { 'vmware-workstation': false } })),
    ).toEqual([])
    expect(
      activeGracefulPrograms(
        makeState({ items: [{ ...VMWARE, supported: false }] }),
      ),
    ).toEqual([])
    expect(
      activeGracefulPrograms(makeState({ items: [{ ...VMWARE, available: false }] })),
    ).toEqual([])
  })

  it('开启且可用时返回生效程序', () => {
    expect(activeGracefulPrograms(makeState())).toEqual([VMWARE])
  })
})

describe('summarizeGracefulShutdown', () => {
  it('Windows 下按总开关与程序状态生成确认文案', () => {
    expect(summarizeGracefulShutdown(makeState(), 'win32')).toBe(
      '开启（VMware Workstation：关机前挂起所有正在运行的虚拟机）',
    )
    expect(summarizeGracefulShutdown(makeState({ enabled: false }), 'win32')).toBe('关闭')
    expect(
      summarizeGracefulShutdown(makeState({ programs: { 'vmware-workstation': false } }), 'win32'),
    ).toBe('开启（无生效程序）')
    expect(summarizeGracefulShutdown(null, 'win32')).toBe('—')
  })

  it('非 Windows 平台视为关闭', () => {
    expect(summarizeGracefulShutdown(makeState(), 'darwin')).toBe('关闭')
  })
})

describe('describeExecutingGraceful', () => {
  it('按生效程序生成执行阶段文案', () => {
    expect(describeExecutingGraceful(makeState())).toBe('正在执行优雅关机：挂起 VMware 虚拟机…')
    expect(describeExecutingGraceful(null)).toBe('正在执行优雅关机…')
    expect(describeExecutingGraceful(makeState({ enabled: false }))).toBe('正在执行优雅关机…')
  })
})

describe('gracefulEnabledLabel', () => {
  it('展示总开关文案', () => {
    expect(gracefulEnabledLabel(makeState())).toBe('开启')
    expect(gracefulEnabledLabel(makeState({ enabled: false }))).toBe('关闭')
    expect(gracefulEnabledLabel(null)).toBe('—')
  })
})
