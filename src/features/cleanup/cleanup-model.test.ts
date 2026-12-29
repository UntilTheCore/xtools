import { describe, expect, it } from 'vitest'
import type {
  CleanupDeleteResult,
  CleanupItemResult,
  CleanupMatchedDir,
  CleanupScanResult,
} from '@shared/cleanup-ipc'
import {
  ABNORMAL_REASON_LABELS,
  abnormalReasonLabel,
  addDirName,
  abnormalReasonLabels,
  appendCommonDirName,
  buildExtensionRows,
  buildMatchRows,
  buildSkipCombo,
  buildStagedRows,
  computeScopeTotals,
  computeTargets,
  countUnresolved,
  describeProgressSummary,
  createTaskId,
  evaluateStartGate,
  formatDirNames,
  ITEM_STATUS_LABELS,
  itemStatusLabel,
  mergeDeleteResults,
  mergePaths,
  normalizeDirName,
  normalizeDirNames,
  normalizeExtension,
  parseDirNames,
  pathKey,
  pruneSelection,
  removeCommonDirName,
  removeDirName,
  removeSkipCombo,
  summarizeItems,
  summarizeRecycleItems,
  toggleDirName,
  unionCustomExts,
  upsertSkipCombo,
} from './cleanup-model'

function match(overrides: Partial<CleanupMatchedDir> = {}): CleanupMatchedDir {
  return {
    path: 'D:\\work\\app\\node_modules',
    depth: 2,
    fileCount: 10,
    totalBytes: 1024,
    isSymlink: false,
    isRootItself: false,
    abnormalReasons: [],
    ...overrides,
  }
}

function scan(overrides: Partial<CleanupScanResult> = {}): CleanupScanResult {
  return {
    taskId: 'task-1',
    canceled: false,
    roots: [
      {
        path: 'D:\\work',
        type: 'directory',
        exists: true,
        fileCount: 100,
        dirCount: 12,
        totalBytes: 4096,
      },
    ],
    matches: [],
    setAbnormalReasons: [],
    scope: { fileCount: 100, dirCount: 12, totalBytes: 4096, extensions: [] },
    ...overrides,
  }
}

function item(overrides: Partial<CleanupItemResult> = {}): CleanupItemResult {
  return {
    path: 'D:\\work\\app\\node_modules',
    status: 'done',
    deletedFiles: 10,
    skippedFiles: 0,
    failedFiles: 0,
    freedBytes: 1024,
    errors: [],
    ...overrides,
  }
}

describe('状态与异常原因文案', () => {
  it('覆盖全部 8 个状态', () => {
    expect(Object.keys(ITEM_STATUS_LABELS)).toHaveLength(8)
    expect(itemStatusLabel('pending')).toBe('待处理')
    expect(itemStatusLabel('scanning')).toBe('扫描中')
    expect(itemStatusLabel('deleting')).toBe('删除中')
    expect(itemStatusLabel('done')).toBe('已完成')
    expect(itemStatusLabel('partial')).toBe('部分完成')
    expect(itemStatusLabel('failed')).toBe('失败')
    expect(itemStatusLabel('cancelled')).toBe('已取消')
    expect(itemStatusLabel('skipped')).toBe('已跳过')
  })

  it('异常原因使用中文标签', () => {
    expect(abnormalReasonLabel('symlink')).toBe('符号链接')
    expect(abnormalReasonLabel('outside-root')).toBe('越界路径')
    expect(abnormalReasonLabel('system-dir')).toBe('系统敏感目录')
    expect(abnormalReasonLabel('unreadable')).toBe('无法读取')
    expect(abnormalReasonLabel('size-limit')).toBe('体积超限')
    expect(abnormalReasonLabel('depth-limit')).toBe('深度超限')
    expect(abnormalReasonLabel('count-limit')).toBe('数量超限')
    expect(Object.keys(ABNORMAL_REASON_LABELS)).toHaveLength(7)
  })

  it('批量转换保持顺序', () => {
    expect(abnormalReasonLabels(['symlink', 'depth-limit'])).toEqual(['符号链接', '深度超限'])
    expect(abnormalReasonLabels([])).toEqual([])
  })
})

describe('路径处理', () => {
  it('Windows 下忽略大小写与分隔符差异', () => {
    expect(pathKey('D:/work/app/', true)).toBe('d:\\work\\app')
    expect(pathKey('D:\\Work', true)).toBe(pathKey('d:/work', true))
    expect(pathKey('/Users/me/app/', false)).toBe('/Users/me/app')
  })

  it('追加路径时去重且保持顺序', () => {
    expect(mergePaths(['D:\\a'], ['D:\\b', 'D:\\a', '  ', 'D:\\c'])).toEqual([
      'D:\\a',
      'D:\\b',
      'D:\\c',
    ])
  })

  it('Windows 下大小写不同的同一路径视为重复', () => {
    expect(mergePaths(['D:\\Work'], ['d:/work'], true)).toEqual(['D:\\Work'])
    expect(mergePaths(['D:\\Work'], ['d:/work'], false)).toEqual(['D:\\Work', 'd:/work'])
  })

  it('目录名去空白，空串视为未启用', () => {
    expect(normalizeDirName('  node_modules ')).toBe('node_modules')
    expect(normalizeDirName('   ')).toBeNull()
    expect(normalizeDirName('')).toBeNull()
    expect(normalizeDirName(undefined)).toBeNull()
  })
})

describe('目录名集合', () => {
  it('规范化集合：去空白、丢弃空值与分隔符、按不区分大小写去重并保留原大小写', () => {
    expect(
      normalizeDirNames([' node_modules ', 'NODE_MODULES', '', 'dist', 'a/b', 'dist', '  ']),
    ).toEqual(['node_modules', 'dist'])
    expect(normalizeDirNames(null)).toEqual([])
    expect(normalizeDirNames(undefined)).toEqual([])
    expect(normalizeDirNames([])).toEqual([])
  })

  it('解析输入：支持逗号、顿号、分号与空白分隔', () => {
    expect(parseDirNames('node_modules, dist')).toEqual(['node_modules', 'dist'])
    expect(parseDirNames('node_modules，dist、coverage; target')).toEqual([
      'node_modules',
      'dist',
      'coverage',
      'target',
    ])
    expect(parseDirNames('   ')).toEqual([])
    expect(parseDirNames('a/b dist')).toEqual(['dist'])
    expect(parseDirNames('dist DIST')).toEqual(['dist'])
  })

  it('添加时拒绝空值与重复项，成功时追加并保留原大小写', () => {
    expect(addDirName(['dist'], ' coverage ')).toEqual(['dist', 'coverage'])
    expect(addDirName(['node_modules'], 'Node_Modules')).toEqual(['node_modules'])
    expect(addDirName(['dist'], '  ')).toEqual(['dist'])
    expect(addDirName(['dist'], 'a/b')).toEqual(['dist'])
  })

  it('移除时忽略大小写', () => {
    expect(removeDirName(['node_modules', 'dist'], 'DIST')).toEqual(['node_modules'])
    expect(removeDirName(['node_modules'], 'missing')).toEqual(['node_modules'])
  })

  it('切换选中状态：已存在则移除，不存在则追加', () => {
    expect(toggleDirName(['node_modules'], 'dist')).toEqual(['node_modules', 'dist'])
    expect(toggleDirName(['node_modules', 'dist'], 'NODE_MODULES')).toEqual(['dist'])
    expect(toggleDirName(['node_modules'], '  ')).toEqual(['node_modules'])
  })

  it('多个目录名用顿号拼接展示', () => {
    expect(formatDirNames(['node_modules', 'dist'])).toBe('node_modules、dist')
    expect(formatDirNames([])).toBe('')
  })
})

describe('常用移除目录名', () => {
  it('追加新名称', () => {
    expect(appendCommonDirName(['dist'], 'coverage')).toEqual(['dist', 'coverage'])
  })

  it('拒绝空值、分隔符与重复项', () => {
    expect(appendCommonDirName(['dist'], '  ')).toBeNull()
    expect(appendCommonDirName(['dist'], 'a/b')).toBeNull()
    expect(appendCommonDirName(['dist'], 'a\\b')).toBeNull()
    expect(appendCommonDirName(['node_modules'], 'Node_Modules')).toBeNull()
  })

  it('删除时忽略大小写', () => {
    expect(removeCommonDirName(['node_modules', 'dist'], 'DIST')).toEqual(['node_modules'])
  })
})

describe('后缀规范化', () => {
  it('转小写并去掉前导点', () => {
    expect(normalizeExtension('.LOG')).toBe('log')
    expect(normalizeExtension('  Map  ')).toBe('map')
    expect(normalizeExtension('..gz')).toBe('gz')
  })

  it('拒绝空值、空白与分隔符', () => {
    expect(normalizeExtension('')).toBeNull()
    expect(normalizeExtension('   ')).toBeNull()
    expect(normalizeExtension('.')).toBeNull()
    expect(normalizeExtension('a b')).toBeNull()
    expect(normalizeExtension('a/b')).toBeNull()
    expect(normalizeExtension('a\\b')).toBeNull()
  })

  it('扫描后缀在前，自定义后缀在后且不重复', () => {
    const rows = buildExtensionRows(
      [
        { ext: 'js', count: 30 },
        { ext: 'log', count: 2 },
      ],
      ['log', 'map'],
    )
    expect(rows).toEqual([
      { ext: 'js', count: 30, custom: false },
      { ext: 'log', count: 2, custom: false },
      { ext: 'map', count: null, custom: true },
    ])
  })

  it('丢弃已不可见的选择', () => {
    const next = pruneSelection(['js', 'log'], new Set(['js']))
    expect([...next]).toEqual(['js'])
  })

  it('补齐自定义后缀时跳过扫描已有的后缀', () => {
    expect(unionCustomExts(['map'], ['js', 'map', 'gz'], new Set(['js']))).toEqual(['map', 'gz'])
  })
})

describe('常用跳过组合', () => {
  it('名称为空或没有后缀时不生成', () => {
    expect(buildSkipCombo('', ['log'])).toBeNull()
    expect(buildSkipCombo('  ', ['log'])).toBeNull()
    expect(buildSkipCombo('日志', [])).toBeNull()
  })

  it('生成时规范化并去重', () => {
    expect(buildSkipCombo(' 日志 ', ['.LOG', 'log', 'map'])).toEqual({
      name: '日志',
      exts: ['log', 'map'],
    })
  })

  it('同名覆盖，否则追加', () => {
    const first = { name: '日志', exts: ['log'] }
    const second = { name: '日志', exts: ['log', 'map'] }
    expect(upsertSkipCombo([first], second)).toEqual([second])
    expect(upsertSkipCombo([first], { name: '缓存', exts: ['tmp'] })).toEqual([
      first,
      { name: '缓存', exts: ['tmp'] },
    ])
  })

  it('按名称删除', () => {
    expect(removeSkipCombo([{ name: '日志', exts: ['log'] }], '日志')).toEqual([])
  })
})

describe('待处理列表', () => {
  it('与扫描结果对齐', () => {
    const rows = buildStagedRows(['D:\\work', 'D:\\missing'], scan(), true)
    expect(rows[0]?.root?.type).toBe('directory')
    expect(rows[1]?.root).toBeNull()
  })

  it('没有扫描结果时全部为空', () => {
    expect(buildStagedRows(['D:\\work'], null).map((row) => row.root)).toEqual([null])
  })
})

describe('匹配行与异常判定', () => {
  it('根目录本身不算异常', () => {
    const [row] = buildMatchRows(
      [match({ path: 'D:\\work\\node_modules', isRootItself: true, abnormalReasons: [] })],
      new Set(),
      new Set(),
    )
    expect(row?.abnormal).toBe(false)
    expect(row?.unresolved).toBe(false)
  })

  it('异常行在排除或确认后变为已处理', () => {
    const abnormal = match({ abnormalReasons: ['symlink', 'depth-limit'] })
    const pending = buildMatchRows([abnormal], new Set(), new Set())
    expect(pending[0]?.unresolved).toBe(true)
    expect(countUnresolved(pending)).toBe(1)

    const excluded = buildMatchRows([abnormal], new Set([pathKey(abnormal.path)]), new Set())
    expect(excluded[0]?.unresolved).toBe(false)
    expect(excluded[0]?.excluded).toBe(true)

    const acknowledged = buildMatchRows([abnormal], new Set(), new Set([pathKey(abnormal.path)]))
    expect(acknowledged[0]?.unresolved).toBe(false)
    expect(acknowledged[0]?.acknowledged).toBe(true)
  })
})

describe('目标列表', () => {
  it('未启用目录名时取存在的待处理路径', () => {
    const result = scan({
      roots: [
        {
          path: 'D:\\work',
          type: 'directory',
          exists: true,
          fileCount: 100,
          dirCount: 12,
          totalBytes: 4096,
        },
        {
          path: 'D:\\gone',
          type: 'file',
          exists: false,
          fileCount: 0,
          dirCount: 0,
          totalBytes: 0,
          error: '路径不存在',
        },
      ],
    })
    expect(computeTargets({ paths: ['D:\\work', 'D:\\gone'], dirNames: [], scan: result, excluded: new Set() })).toEqual([
      'D:\\work',
    ])
  })

  it('启用目录名时只取匹配目录并跳过被排除项', () => {
    const result = scan({
      matches: [
        match({ path: 'D:\\work\\a\\node_modules' }),
        match({ path: 'D:\\work\\b\\node_modules' }),
      ],
    })
    expect(
      computeTargets({
        paths: ['D:\\work'],
        dirNames: ['node_modules'],
        scan: result,
        excluded: new Set([pathKey('D:\\work\\b\\node_modules')]),
      }),
    ).toEqual(['D:\\work\\a\\node_modules'])
  })

  it('没有扫描结果时没有目标', () => {
    expect(computeTargets({ paths: ['D:\\work'], dirNames: [], scan: null, excluded: new Set() })).toEqual([])
  })

  it('汇总目标范围内的文件数与大小（排除项不计入）', () => {
    const result = scan({
      matches: [
        match({ path: 'D:\\work\\a\\node_modules', fileCount: 10, totalBytes: 100 }),
        match({ path: 'D:\\work\\b\\node_modules', fileCount: 5, totalBytes: 50 }),
      ],
    })
    expect(computeScopeTotals(['D:\\work\\a\\node_modules'], result)).toEqual({
      targetCount: 1,
      fileCount: 10,
      totalBytes: 100,
    })
  })

  it('整路径模式按根路径统计', () => {
    expect(computeScopeTotals(['D:\\work'], scan())).toEqual({
      targetCount: 1,
      fileCount: 100,
      totalBytes: 4096,
    })
  })
})

describe('开始按钮启用规则', () => {
  const base = {
    paths: ['D:\\work'],
    dirNames: [],
    scan: scan(),
    excluded: new Set<string>(),
    acknowledged: new Set<string>(),
    setAcknowledged: false,
    scanning: false,
    scanError: null,
    running: false,
  }

  it('没有任何待处理路径时禁用', () => {
    const gate = evaluateStartGate({ ...base, paths: [] })
    expect(gate.canStart).toBe(false)
    expect(gate.reason).toBe('nothing-staged')
  })

  it('扫描中 / 扫描失败 / 扫描被取消时禁用', () => {
    expect(evaluateStartGate({ ...base, scanning: true }).reason).toBe('scanning')
    expect(evaluateStartGate({ ...base, scanError: 'boom' }).reason).toBe('scan-failed')
    expect(evaluateStartGate({ ...base, scan: scan({ canceled: true }) }).reason).toBe(
      'scan-canceled',
    )
  })

  it('没有扫描结果时禁用', () => {
    expect(evaluateStartGate({ ...base, scan: null }).reason).toBe('no-scan')
  })

  it('目录名无匹配时禁用', () => {
    const gate = evaluateStartGate({ ...base, dirNames: ['node_modules'] })
    expect(gate.canStart).toBe(false)
    expect(gate.reason).toBe('no-match')
  })

  it('存在未处理异常路径时禁用，处理后启用', () => {
    const result = scan({
      matches: [match({ abnormalReasons: ['system-dir'] }), match({ path: 'D:\\work\\b' })],
    })
    const blocked = evaluateStartGate({ ...base, dirNames: ['node_modules'], scan: result })
    expect(blocked.canStart).toBe(false)
    expect(blocked.reason).toBe('abnormal-unresolved')
    expect(blocked.unresolved).toBe(1)

    const acknowledged = new Set([pathKey('D:\\work\\app\\node_modules')])
    const allowed = evaluateStartGate({
      ...base,
      dirNames: ['node_modules'],
      scan: result,
      acknowledged,
    })
    expect(allowed.canStart).toBe(true)
    expect(allowed.targets).toHaveLength(2)
  })

  it('集合级异常需要单独确认', () => {
    const result = scan({
      matches: [match()],
      setAbnormalReasons: ['count-limit'],
    })
    expect(
      evaluateStartGate({ ...base, dirNames: ['node_modules'], scan: result }).reason,
    ).toBe('abnormal-unresolved')
    expect(
      evaluateStartGate({ ...base, dirNames: ['node_modules'], scan: result, setAcknowledged: true })
        .canStart,
    ).toBe(true)
  })

  it('全部匹配被排除后没有目标', () => {
    const result = scan({ matches: [match()] })
    const gate = evaluateStartGate({
      ...base,
      dirNames: ['node_modules'],
      scan: result,
      excluded: new Set([pathKey('D:\\work\\app\\node_modules')]),
    })
    expect(gate.canStart).toBe(false)
    expect(gate.reason).toBe('no-target')
  })

  it('执行中禁用', () => {
    expect(evaluateStartGate({ ...base, running: true }).reason).toBe('running')
  })

  it('整路径模式可直接开始', () => {
    const gate = evaluateStartGate(base)
    expect(gate.canStart).toBe(true)
    expect(gate.reason).toBeNull()
    expect(gate.targets).toEqual(['D:\\work'])
  })
})

describe('执行结果汇总', () => {
  it('累加各项并收集可重试路径', () => {
    const summary = summarizeItems([
      item({ path: 'a', deletedFiles: 10, skippedFiles: 2, freedBytes: 100 }),
      item({ path: 'b', status: 'partial', deletedFiles: 5, failedFiles: 1, freedBytes: 50 }),
      item({ path: 'c', status: 'failed', failedFiles: 3, deletedFiles: 0, freedBytes: 0 }),
      item({ path: 'd', status: 'skipped', skippedFiles: 4, deletedFiles: 0, freedBytes: 0 }),
    ])
    expect(summary.deletedFiles).toBe(15)
    expect(summary.skippedFiles).toBe(6)
    expect(summary.failedFiles).toBe(4)
    expect(summary.freedBytes).toBe(150)
    expect(summary.retryPaths).toEqual(['b', 'c'])
  })

  it('重试结果与同路径旧结果累加，状态取最新一轮并保留提权标记', () => {
    const previous: CleanupDeleteResult = {
      taskId: 'a',
      canceled: false,
      items: [
        item({
          path: 'x',
          status: 'partial',
          deletedFiles: 2,
          failedFiles: 1,
          freedBytes: 20,
          errors: ['EBUSY x: 占用'],
        }),
        item({ path: 'y' }),
      ],
      needsElevation: true,
    }
    const next: CleanupDeleteResult = {
      taskId: 'b',
      canceled: false,
      items: [
        item({ path: 'x', status: 'done', deletedFiles: 1, failedFiles: 0, freedBytes: 10, errors: [] }),
      ],
      needsElevation: false,
    }
    const merged = mergeDeleteResults(previous, next)
    expect(merged.items.map((entry) => entry.path)).toEqual(['x', 'y'])
    expect(merged.items[0]).toEqual({
      path: 'x',
      status: 'done',
      deletedFiles: 3,
      skippedFiles: 0,
      failedFiles: 1,
      freedBytes: 30,
      errors: [],
    })
    expect(merged.items[1]).toEqual(item({ path: 'y' }))
    expect(merged.needsElevation).toBe(true)
    expect(merged.taskId).toBe('b')
  })

  it('未重试的项保持原样，新路径追加在末尾', () => {
    const previous: CleanupDeleteResult = {
      taskId: 'a',
      canceled: false,
      items: [item({ path: 'x', status: 'failed', failedFiles: 2 })],
      needsElevation: false,
    }
    const next: CleanupDeleteResult = {
      taskId: 'b',
      canceled: false,
      items: [item({ path: 'z', deletedFiles: 5 })],
      needsElevation: false,
    }
    const merged = mergeDeleteResults(previous, next)
    expect(merged.items.map((entry) => entry.path)).toEqual(['x', 'z'])
    expect(merged.items[0]?.failedFiles).toBe(2)
    expect(merged.items[1]?.deletedFiles).toBe(5)
  })

  it('仅大小写不同的路径在 Windows 下合并为一行并累加', () => {
    const previous: CleanupDeleteResult = {
      taskId: 'a',
      canceled: false,
      items: [item({ path: 'D:\\Work\\node_modules', deletedFiles: 2, freedBytes: 20 })],
      needsElevation: false,
    }
    const next: CleanupDeleteResult = {
      taskId: 'b',
      canceled: false,
      items: [item({ path: 'd:/work/node_modules', deletedFiles: 1, freedBytes: 10 })],
      needsElevation: false,
    }
    const merged = mergeDeleteResults(previous, next, true)
    expect(merged.items).toHaveLength(1)
    expect(merged.items[0]?.path).toBe('d:/work/node_modules')
    expect(merged.items[0]?.deletedFiles).toBe(3)
    expect(merged.items[0]?.freedBytes).toBe(30)
  })
})

describe('回收站模式汇总', () => {
  it('按目标项计数，并累加已移入的文件数与大小', () => {
    const summary = summarizeRecycleItems([
      item({ path: 'a', status: 'done', deletedFiles: 12, freedBytes: 2048 }),
      item({ path: 'b', status: 'done', deletedFiles: 3, freedBytes: 512 }),
      item({ path: 'c', status: 'failed', errors: ['EPERM c: 拒绝访问'] }),
      item({ path: 'd', status: 'cancelled' }),
    ])
    expect(summary).toEqual({
      trashedItems: 2,
      failedItems: 1,
      trashedFiles: 15,
      trashedBytes: 2560,
    })
  })

  it('没有项时为 0', () => {
    expect(summarizeRecycleItems([])).toEqual({
      trashedItems: 0,
      failedItems: 0,
      trashedFiles: 0,
      trashedBytes: 0,
    })
  })
})

describe('任务 id', () => {
  it('生成非空且互不相同的 id', () => {
    const ids = new Set(Array.from({ length: 20 }, () => createTaskId()))
    expect(ids.size).toBe(20)
    for (const id of ids) expect(id.length).toBeGreaterThan(0)
  })
})

describe('进度摘要', () => {
  it('按目标项数展示完成进度', () => {
    const text = describeProgressSummary({
      percent: 40,
      finishedTargets: 2,
      totalTargets: 5,
      releasedBytes: 0,
    })
    expect(text).toBe('已完成 2 / 5 项 · 40%')
  })

  it('全部完成时显示 100%', () => {
    const text = describeProgressSummary({
      percent: 100,
      finishedTargets: 5,
      totalTargets: 5,
      releasedBytes: 0,
    })
    expect(text).toBe('已完成 5 / 5 项 · 100%')
  })
})
