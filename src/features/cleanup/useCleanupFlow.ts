import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { APP_CHANNELS, type AppInfo } from '@shared/app-ipc'
import {
  CLEANUP_CHANNELS,
  type CleanupDeleteProgressEvent,
  type CleanupDeleteResult,
  type CleanupItemResult,
  type CleanupProgressEvent,
  type CleanupQuitConfirmReply,
  type CleanupQuitConfirmRequest,
  type CleanupScanResult,
} from '@shared/cleanup-ipc'
import { DIALOG_CHANNELS, type PickPathsResult } from '@shared/dialog-ipc'
import {
  DEFAULT_SETTINGS,
  SETTINGS_CHANNELS,
  type Settings,
  type SkipCombo,
} from '@shared/settings-ipc'
import { getDroppedPaths, invoke, platform, subscribe } from '@/lib/ipc'
import {
  addDirName,
  appendCommonDirName,
  buildExtensionRows,
  buildMatchRows,
  buildSkipCombo,
  buildStagedRows,
  buildTargetStats,
  computeScopeTotals,
  createTaskId,
  evaluateStartGate,
  mergeDeleteResults,
  mergePaths,
  normalizeDirNames,
  normalizeExtension,
  parseDirNames,
  pathKey,
  pruneSelection,
  removeCommonDirName as removeDirNameFromList,
  removeDirName,
  removeSkipCombo,
  summarizeItems,
  toggleDirName,
  unionCustomExts,
  upsertSkipCombo,
  type MatchRow,
  type ProgressSummary,
  type StagedRow,
  type StartGate,
  type UiItemStatus,
  type ExtensionRow,
  type ResultSummary,
} from './cleanup-model'
import { targetProgress } from './progress-model'
import {
  consumeQuitConfirmRequest,
  usePendingQuitConfirm,
} from './quitConfirmRequest'
/** 目录名输入的防抖时长（毫秒） */
const DIR_NAME_DEBOUNCE_MS = 400

/**
 * 本次应用运行内是否不再提示"打开跳过后缀需重新扫描"。
 * 模块级变量：切换页面后仍有效，重启应用后恢复提示。
 */
let skipExtRestartSilenced = false

export type FlowPhase = 'idle' | 'running' | 'done'

export interface ExecItem {
  path: string
  status: UiItemStatus
  processed: number
  releasedBytes: number
  deletedFiles: number
  skippedFiles: number
  failedFiles: number
  errors: string[]
}

interface LastRun {
  permanent: boolean
  skipExts: string[]
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function toExecItem(item: CleanupItemResult): ExecItem {
  return {
    path: item.path,
    status: item.status,
    processed: item.deletedFiles + item.skippedFiles + item.failedFiles,
    releasedBytes: item.freedBytes,
    deletedFiles: item.deletedFiles,
    skippedFiles: item.skippedFiles,
    failedFiles: item.failedFiles,
    errors: item.errors,
  }
}

function idleExecItem(path: string): ExecItem {
  return {
    path,
    status: 'pending',
    processed: 0,
    releasedBytes: 0,
    deletedFiles: 0,
    skippedFiles: 0,
    failedFiles: 0,
    errors: [],
  }
}

const EMPTY_PROGRESS: ProgressSummary = {
  percent: 0,
  finishedTargets: 0,
  totalTargets: 0,
  releasedBytes: 0,
}

export interface CleanupFlow {
  // 待处理区
  stagedRows: StagedRow[]
  stagedCount: number
  addDroppedFiles: (files: FileList | File[]) => void
  pickPaths: () => Promise<void>
  removePath: (path: string) => void
  clearPaths: () => void
  // 高级设置
  settings: Settings
  updateSettings: (patch: Partial<Settings>) => void
  // 目录名（名称集合，按并集匹配）
  dirNames: string[]
  setDirNames: (next: string[]) => void
  addDirNames: (raw: string) => void
  removeDirName: (name: string) => void
  toggleDirName: (name: string) => void
  clearDirNames: () => void
  activeDirNames: string[]
  /** 深度扫描：关闭后只在根路径第一层匹配目录名；仅本次运行有效，不持久化 */
  deepScan: boolean
  setDeepScan: (next: boolean) => void
  commonDirNames: string[]
  addCommonDirName: (raw: string) => void
  removeCommonDirName: (name: string) => void
  // 扫描
  scanning: boolean
  scanProgress: { scannedDirs: number; matched: number } | null
  scanError: string | null
  scanCanceled: boolean
  cancelScan: () => void
  rescan: () => void
  // 匹配与异常
  matchRows: MatchRow[]
  setAbnormalReasons: CleanupScanResult['setAbnormalReasons']
  setAcknowledged: boolean
  acknowledgeSet: () => void
  excludeMatch: (path: string) => void
  includeMatch: (path: string) => void
  acknowledgeMatch: (path: string) => void
  unacknowledgeMatch: (path: string) => void
  // 跳过后缀
  skipExtEnabled: boolean
  setSkipExtEnabled: (next: boolean) => void
  skipExtRestartOpen: boolean
  confirmSkipExtRestart: (silence: boolean) => void
  cancelSkipExtRestart: () => void
  extensionRows: ExtensionRow[]
  selectedExts: ReadonlySet<string>
  toggleExt: (ext: string, checked: boolean) => void
  addCustomExt: (raw: string) => boolean
  removeCustomExt: (ext: string) => void
  skipCombos: SkipCombo[]
  saveSkipCombo: (name: string) => boolean
  applySkipCombo: (combo: SkipCombo) => void
  deleteSkipCombo: (name: string) => void
  // 删除方式
  permanent: boolean
  setPermanent: (next: boolean) => void
  // 确认与执行
  gate: StartGate
  totals: { targetCount: number; fileCount: number; totalBytes: number }
  confirmOpen: boolean
  setConfirmOpen: (open: boolean) => void
  startExecution: () => void
  cancelExecution: () => void
  phase: FlowPhase
  execItems: ExecItem[]
  /** 执行态的汇总进度（按目标项数） */
  progress: ProgressSummary
  runError: string | null
  // 退出确认
  quitConfirm: CleanupQuitConfirmRequest | null
  replyQuitConfirm: (action: 'quit' | 'stay') => void
  // 结果
  result: CleanupDeleteResult | null
  summary: ResultSummary | null
  /** 结果对应的删除方式：回收站模式下主进程不返回文件计数 */
  resultPermanent: boolean
  retryFailed: () => void
  // 其他
  notice: string | null
  dismissNotice: () => void
  appInfo: AppInfo | null
}

/** 文件清理页的全部状态与副作用：扫描、执行、取消、重试与设置持久化。 */
export function useCleanupFlow(): CleanupFlow {
  const caseInsensitive = platform === 'win32'

  const [paths, setPaths] = useState<string[]>([])
  const [dirNames, setDirNamesState] = useState<string[]>([])
  const [debouncedDirNames, setDebouncedDirNames] = useState<string[]>([])
  const [deepScan, setDeepScan] = useState(true)
  const [scan, setScan] = useState<CleanupScanResult | null>(null)
  const [scanning, setScanning] = useState(false)
  const [scanProgress, setScanProgress] = useState<{ scannedDirs: number; matched: number } | null>(
    null,
  )
  const [scanError, setScanError] = useState<string | null>(null)
  const [scanNonce, setScanNonce] = useState(0)

  const [excluded, setExcluded] = useState<Set<string>>(() => new Set())
  const [acknowledged, setAcknowledgedKeys] = useState<Set<string>>(() => new Set())
  const [setAcknowledged, setSetAcknowledged] = useState(false)

  const [selectedExts, setSelectedExts] = useState<Set<string>>(() => new Set())
  const [customExts, setCustomExts] = useState<string[]>([])
  const [skipExtEnabled, setSkipExtEnabledState] = useState(false)
  const [skipExtRestartOpen, setSkipExtRestartOpen] = useState(false)
  const collectExtRef = useRef(false)
  const [scanCollectedExtensions, setScanCollectedExtensions] = useState(false)
  const activeScanRef = useRef<{ taskId: string; collect: boolean } | null>(null)
  /** 补后缀统计的重扫不清空异常路径的排除/确认状态 */
  const preserveAbnormalRef = useRef(false)

  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS)
  const [permanent, setPermanentState] = useState(DEFAULT_SETTINGS.permanentDelete)
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null)

  const [confirmOpen, setConfirmOpen] = useState(false)
  const [phase, setPhase] = useState<FlowPhase>('idle')
  const [execItems, setExecItems] = useState<ExecItem[]>([])
  const [progress, setProgress] = useState<ProgressSummary>(EMPTY_PROGRESS)
  const [result, setResult] = useState<CleanupDeleteResult | null>(null)
  const [runError, setRunError] = useState<string | null>(null)
  const [lastRun, setLastRun] = useState<LastRun | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const scanTaskRef = useRef<string | null>(null)
  const deleteTaskRef = useRef<string | null>(null)
  const pendingQuitConfirm = usePendingQuitConfirm()

  // ── 初始化：设置与权限信息 ──────────────────────────────────────
  useEffect(() => {
    let active = true
    invoke<Settings>(SETTINGS_CHANNELS.get)
      .then((next) => {
        if (!active) return
        setSettings(next)
        setPermanentState(next.permanentDelete)
        // 页面加载时默认填充上次执行使用的目录名集合（没有历史时留空）
        if (next.lastDirNames.length > 0) setDirNamesState(normalizeDirNames(next.lastDirNames))
      })
      .catch(() => {
        // 读取失败时沿用默认设置
      })
    invoke<AppInfo>(APP_CHANNELS.info)
      .then((info) => {
        if (active) setAppInfo(info)
      })
      .catch(() => {
        // 权限信息缺失时结果区不显示提权入口
      })
    return () => {
      active = false
    }
  }, [])

  // ── 目录名防抖 ──────────────────────────────────────────────────
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedDirNames(dirNames), DIR_NAME_DEBOUNCE_MS)
    return () => window.clearTimeout(timer)
  }, [dirNames])

  // ── 扫描 ────────────────────────────────────────────────────────
  useEffect(() => {
    const preserveAbnormal = preserveAbnormalRef.current
    preserveAbnormalRef.current = false

    if (paths.length === 0) {
      setScan(null)
      setScanProgress(null)
      setScanError(null)
      setScanCollectedExtensions(false)
      setScanning(false)
      setExcluded(new Set())
      setAcknowledgedKeys(new Set())
      setSetAcknowledged(false)
      return
    }

    const taskId = createTaskId()
    const collectExtensions = collectExtRef.current
    scanTaskRef.current = taskId
    activeScanRef.current = { taskId, collect: collectExtensions }
    let active = true

    setScanning(true)
    setScanError(null)
    setScanProgress(null)
    if (!preserveAbnormal) {
      setExcluded(new Set())
      setAcknowledgedKeys(new Set())
      setSetAcknowledged(false)
    }

    invoke<CleanupScanResult>(CLEANUP_CHANNELS.scan, {
      taskId,
      paths,
      dirNames: normalizeDirNames(debouncedDirNames),
      excludeDirNames: settings.excludeDirsEnabled ? settings.excludeDirNames : [],
      shallow: !deepScan,
      collectExtensions,
    })
      .then((next) => {
        if (!active) return
        setScan(next)
        setScanCollectedExtensions(collectExtensions)
      })
      .catch((error: unknown) => {
        if (!active) return
        setScan(null)
        setScanCollectedExtensions(false)
        setScanError(errorMessage(error))
      })
      .finally(() => {
        if (!active) return
        setScanning(false)
        if (scanTaskRef.current === taskId) scanTaskRef.current = null
        if (activeScanRef.current?.taskId === taskId) activeScanRef.current = null
      })

    return () => {
      active = false
      if (activeScanRef.current?.taskId === taskId) activeScanRef.current = null
      if (scanTaskRef.current === taskId) {
        scanTaskRef.current = null
        void invoke(CLEANUP_CHANNELS.cancelScan, { taskId }).catch(() => {
          // 取消失败不影响后续扫描
        })
      }
    }
  }, [
    paths,
    debouncedDirNames,
    scanNonce,
    deepScan,
    settings.excludeDirsEnabled,
    settings.excludeDirNames,
  ])

  // ── 进度事件：按 taskId 过滤 ────────────────────────────────────
  useEffect(() => {
    const unsubscribe = subscribe<CleanupProgressEvent>(CLEANUP_CHANNELS.progress, (event) => {
      if (event.phase === 'scan') {
        if (event.taskId !== scanTaskRef.current) return
        setScanProgress({ scannedDirs: event.scannedDirs, matched: event.matched })
        return
      }

      if (event.taskId !== deleteTaskRef.current) return
      const progressEvent: CleanupDeleteProgressEvent = event
      setProgress((previous) => ({
        percent: progressEvent.percent,
        finishedTargets: progressEvent.itemDone ? progressEvent.index + 1 : progressEvent.index,
        totalTargets: progressEvent.total,
        releasedBytes: progressEvent.itemDone
          ? previous.releasedBytes + progressEvent.releasedBytes
          : previous.releasedBytes,
      }))
      setExecItems((previous) => {
        const current = previous[progressEvent.index]
        if (!current || current.path !== progressEvent.target) return previous
        const next = [...previous]
        next[progressEvent.index] = {
          ...current,
          status: 'deleting',
          processed: progressEvent.processed,
          releasedBytes: progressEvent.releasedBytes,
          deletedFiles: progressEvent.deletedFiles,
          skippedFiles: progressEvent.skippedFiles,
          failedFiles: progressEvent.failedFiles,
        }
        return next
      })
    })
    return unsubscribe
  }, [])

  // ── 派生数据 ────────────────────────────────────────────────────
  const activeDirNames = useMemo(() => normalizeDirNames(debouncedDirNames), [debouncedDirNames])

  const stagedRows = useMemo(
    () => buildStagedRows(paths, scan, caseInsensitive),
    [paths, scan, caseInsensitive],
  )

  const matchRows = useMemo(
    () => buildMatchRows(scan?.matches ?? [], excluded, acknowledged, caseInsensitive),
    [scan, excluded, acknowledged, caseInsensitive],
  )

  const extensionRows = useMemo(
    () => buildExtensionRows(scan?.scope.extensions ?? [], customExts),
    [scan, customExts],
  )

  // 扫描结果变化后，丢弃已不在列表中的后缀选择；未统计后缀时保留选择
  useEffect(() => {
    if (!scan || !scanCollectedExtensions) return
    const available = new Set([
      ...scan.scope.extensions.map((item) => item.ext),
      ...customExts,
    ])
    setSelectedExts((previous) => {
      const next = pruneSelection(previous, available)
      return next.size === previous.size ? previous : next
    })
  }, [scan, customExts, scanCollectedExtensions])

  const gate = useMemo(
    () =>
      evaluateStartGate({
        paths,
        dirNames: activeDirNames,
        scan,
        excluded,
        acknowledged,
        setAcknowledged,
        caseInsensitive,
        scanning,
        scanError,
        running: phase !== 'idle' && phase !== 'done',
      }),
    [
      paths,
      activeDirNames,
      scan,
      excluded,
      acknowledged,
      setAcknowledged,
      caseInsensitive,
      scanning,
      scanError,
      phase,
    ],
  )

  const totals = useMemo(
    () => computeScopeTotals(gate.targets, scan, caseInsensitive),
    [gate.targets, scan, caseInsensitive],
  )

  const summary = useMemo(() => (result ? summarizeItems(result.items) : null), [result])

  /** 汇总进度：按目标项数（已完成 / 总目标数）。 */
  const progressSummary = useMemo<ProgressSummary>(() => {
    if (phase !== 'done') return progress
    const totalTargets = progress.totalTargets
    return {
      percent: targetProgress(totalTargets, totalTargets),
      finishedTargets: totalTargets,
      totalTargets,
      releasedBytes: progress.releasedBytes,
    }
  }, [phase, progress])
  // ── 待处理区操作 ────────────────────────────────────────────────
  const resetResult = useCallback(() => {
    setResult(null)
    setExecItems([])
    setRunError(null)
    setLastRun(null)
    setProgress(EMPTY_PROGRESS)
    setPhase((current) => (current === 'running' ? current : 'idle'))
  }, [])

  const addPaths = useCallback(
    (incoming: readonly string[]) => {
      if (incoming.length === 0) return
      const next = mergePaths(paths, incoming, caseInsensitive)
      if (next.length === paths.length) return
      setPaths(next)
      resetResult()
    },
    [paths, caseInsensitive, resetResult],
  )

  const addDroppedFiles = useCallback(
    (files: FileList | File[]) => {
      const dropped = getDroppedPaths(files)
      if (dropped.length === 0) {
        setNotice('无法读取拖入项的路径，请点击区域选择文件夹')
        return
      }
      addPaths(dropped)
    },
    [addPaths],
  )

  const pickPaths = useCallback(async () => {
    try {
      const response = await invoke<PickPathsResult>(DIALOG_CHANNELS.pickPaths)
      if (response.canceled || response.paths.length === 0) return
      addPaths(response.paths)
    } catch (error) {
      setNotice(`选择路径失败：${errorMessage(error)}`)
    }
  }, [addPaths])

  const removePath = useCallback(
    (path: string) => {
      const key = pathKey(path, caseInsensitive)
      setPaths((previous) => previous.filter((item) => pathKey(item, caseInsensitive) !== key))
      resetResult()
    },
    [caseInsensitive, resetResult],
  )

  const clearPaths = useCallback(() => {
    setPaths([])
    resetResult()
  }, [resetResult])

  // ── 扫描控制 ────────────────────────────────────────────────────
  const cancelScan = useCallback(() => {
    const taskId = scanTaskRef.current
    if (!taskId) return
    void invoke(CLEANUP_CHANNELS.cancelScan, { taskId }).catch(() => {
      // 取消失败时扫描会自然结束
    })
  }, [])

  const rescan = useCallback(() => setScanNonce((value) => value + 1), [])

  // ── 异常路径处理 ────────────────────────────────────────────────
  const excludeMatch = useCallback(
    (path: string) => {
      setExcluded((previous) => new Set(previous).add(pathKey(path, caseInsensitive)))
    },
    [caseInsensitive],
  )

  const includeMatch = useCallback(
    (path: string) => {
      const key = pathKey(path, caseInsensitive)
      setExcluded((previous) => {
        const next = new Set(previous)
        next.delete(key)
        return next
      })
    },
    [caseInsensitive],
  )

  const acknowledgeMatch = useCallback(
    (path: string) => {
      setAcknowledgedKeys((previous) => new Set(previous).add(pathKey(path, caseInsensitive)))
    },
    [caseInsensitive],
  )

  const unacknowledgeMatch = useCallback(
    (path: string) => {
      const key = pathKey(path, caseInsensitive)
      setAcknowledgedKeys((previous) => {
        const next = new Set(previous)
        next.delete(key)
        return next
      })
    },
    [caseInsensitive],
  )

  const acknowledgeSet = useCallback(() => setSetAcknowledged(true), [])

  // ── 设置持久化 ──────────────────────────────────────────────────
  const updateSettings = useCallback(async (patch: Partial<Settings>) => {
    try {
      const next = await invoke<Settings>(SETTINGS_CHANNELS.update, patch)
      setSettings(next)
    } catch (error) {
      setNotice(`保存设置失败：${errorMessage(error)}`)
    }
  }, [])

  // ── 目录名集合 ──────────────────────────────────────────────────
  const setDirNames = useCallback((next: string[]) => {
    setDirNamesState(normalizeDirNames(next))
  }, [])

  const addDirNames = useCallback((raw: string) => {
    const parsed = parseDirNames(raw)
    if (parsed.length === 0) {
      setNotice('请输入有效的目录名')
      return
    }
    setDirNamesState((previous) => parsed.reduce((acc, name) => addDirName(acc, name), previous))
  }, [])

  const removeDirNameItem = useCallback((name: string) => {
    setDirNamesState((previous) => removeDirName(previous, name))
  }, [])

  const toggleDirNameItem = useCallback((name: string) => {
    setDirNamesState((previous) => toggleDirName(previous, name))
  }, [])

  const clearDirNames = useCallback(() => setDirNamesState([]), [])

  const addCommonDirName = useCallback(
    (raw: string) => {
      const next = appendCommonDirName(settings.commonDirNames, raw)
      if (!next) {
        setNotice('该目录名已在常用列表中，或不是合法的目录名')
        return
      }
      void updateSettings({ commonDirNames: next })
    },
    [settings.commonDirNames, updateSettings],
  )

  const removeCommonDirName = useCallback(
    (name: string) => {
      void updateSettings({ commonDirNames: removeDirNameFromList(settings.commonDirNames, name) })
    },
    [settings.commonDirNames, updateSettings],
  )

  const setPermanent = useCallback(
    (next: boolean) => {
      setPermanentState(next)
      void updateSettings({ permanentDelete: next })
    },
    [updateSettings],
  )

  // ── 跳过后缀 ────────────────────────────────────────────────────
  /** 打开跳过后缀前是否需要补一次带后缀统计的扫描。 */
  const needsExtRescan = useCallback((): boolean => {
    if (paths.length === 0 || scanError || phase === 'running') return false
    // 目录名过滤不会进入待删目录；补扫也无法得到目标内部的后缀分布。
    if (activeDirNames.length > 0) return false
    const activeScan = activeScanRef.current
    if (activeScan) return !activeScan.collect
    if (!scan || scan.canceled) return false
    return !scanCollectedExtensions
  }, [paths.length, scanError, phase, activeDirNames, scan, scanCollectedExtensions])

  const setSkipExtEnabled = useCallback(
    (next: boolean) => {
      if (next === skipExtEnabled) return
      if (!next) {
        collectExtRef.current = false
        setSkipExtEnabledState(false)
        return
      }
      if (!needsExtRescan()) {
        collectExtRef.current = true
        setSkipExtEnabledState(true)
        return
      }
      if (skipExtRestartSilenced) {
        collectExtRef.current = true
        preserveAbnormalRef.current = true
        setSkipExtEnabledState(true)
        setScanNonce((value) => value + 1)
        return
      }
      setSkipExtRestartOpen(true)
    },
    [skipExtEnabled, needsExtRescan],
  )

  const confirmSkipExtRestart = useCallback((silence: boolean) => {
    if (silence) skipExtRestartSilenced = true
    setSkipExtRestartOpen(false)
    collectExtRef.current = true
    preserveAbnormalRef.current = true
    setSkipExtEnabledState(true)
    setScanNonce((value) => value + 1)
  }, [])

  const cancelSkipExtRestart = useCallback(() => setSkipExtRestartOpen(false), [])

  const toggleExt = useCallback((ext: string, checked: boolean) => {
    setSelectedExts((previous) => {
      const next = new Set(previous)
      if (checked) next.add(ext)
      else next.delete(ext)
      return next
    })
  }, [])

  const addCustomExt = useCallback((raw: string): boolean => {
    const ext = normalizeExtension(raw)
    if (!ext) {
      setNotice('请输入有效的后缀，例如 log')
      return false
    }
    setCustomExts((previous) => (previous.includes(ext) ? previous : [...previous, ext]))
    setSelectedExts((previous) => new Set(previous).add(ext))
    return true
  }, [])

  const removeCustomExt = useCallback((ext: string) => {
    setCustomExts((previous) => previous.filter((item) => item !== ext))
    setSelectedExts((previous) => {
      const next = new Set(previous)
      next.delete(ext)
      return next
    })
  }, [])

  const saveSkipCombo = useCallback(
    (name: string): boolean => {
      const combo = buildSkipCombo(name, selectedExts)
      if (!combo) {
        setNotice('请先勾选要跳过的后缀，并填写组合名称')
        return false
      }
      void updateSettings({ skipCombos: upsertSkipCombo(settings.skipCombos, combo) })
      return true
    },
    [selectedExts, settings.skipCombos, updateSettings],
  )

  const applySkipCombo = useCallback(
    (combo: SkipCombo) => {
      const known = new Set((scan?.scope.extensions ?? []).map((item) => item.ext))
      setCustomExts((previous) => unionCustomExts(previous, combo.exts, known))
      setSelectedExts(new Set(combo.exts))
    },
    [scan],
  )

  const deleteSkipCombo = useCallback(
    (name: string) => {
      void updateSettings({ skipCombos: removeSkipCombo(settings.skipCombos, name) })
    },
    [settings.skipCombos, updateSettings],
  )

  // ── 执行 ────────────────────────────────────────────────────────
  /** 直接删除目标；进度按目标项数，回收站模式的扫描统计随请求带给主进程。 */
  const runDeletion = useCallback(
    async (
      targets: string[],
      options: { merge: boolean; permanent: boolean; skipExts: string[] },
    ): Promise<void> => {
      if (targets.length === 0) return

      const taskId = createTaskId()
      deleteTaskRef.current = taskId
      setRunError(null)
      setPhase('running')
      setExecItems(targets.map(idleExecItem))
      setProgress({
        percent: 0,
        finishedTargets: 0,
        totalTargets: targets.length,
        releasedBytes: 0,
      })

      try {
        const response = await invoke<CleanupDeleteResult>(CLEANUP_CHANNELS.start, {
          taskId,
          targets,
          permanent: options.permanent,
          skipExts: options.skipExts,
          targetStats: buildTargetStats(targets, scan, caseInsensitive),
        })
        setExecItems(response.items.map(toExecItem))
        setResult((previous) =>
          options.merge && previous
            ? mergeDeleteResults(previous, response, caseInsensitive)
            : response,
        )
      } catch (error) {
        const message = errorMessage(error)
        setRunError(message)
        setNotice(`删除失败：${message}`)
        setExecItems((previous) =>
          previous.map((item) =>
            item.status === 'pending' || item.status === 'deleting'
              ? { ...item, status: 'failed', errors: [message] }
              : item,
          ),
        )
      } finally {
        deleteTaskRef.current = null
        setPhase('done')
      }
    },
    [caseInsensitive, scan],
  )

  const startExecution = useCallback(() => {
    if (!gate.canStart || gate.targets.length === 0) return
    const skipExts = permanent && skipExtEnabled ? [...selectedExts] : []
    setLastRun({ permanent, skipExts })
    setConfirmOpen(false)
    // 记录本次使用的目录名集合，供下次进入页面默认填充；执行完成后当前输入保留
    if (activeDirNames.length > 0) {
      void updateSettings({ lastDirNames: activeDirNames })
    }
    void runDeletion(gate.targets, { merge: false, permanent, skipExts }).then(() => {
      // 执行完成后重置勾选的后缀（开关保持当前状态）
      setSelectedExts(new Set())
    })
  }, [
    gate,
    permanent,
    skipExtEnabled,
    selectedExts,
    activeDirNames,
    updateSettings,
    runDeletion,
  ])

  const cancelExecution = useCallback(() => {
    const taskId = deleteTaskRef.current
    if (!taskId) return
    void invoke(CLEANUP_CHANNELS.cancel, { taskId }).catch(() => {
      // 取消失败时任务会自然结束
    })
  }, [])

  const retryFailed = useCallback(() => {
    if (!result || !lastRun || phase !== 'done') return
    const targets = summarizeItems(result.items).retryPaths
    if (targets.length === 0) return
    void runDeletion(targets, {
      merge: true,
      permanent: lastRun.permanent,
      skipExts: lastRun.skipExts,
    })
  }, [result, lastRun, phase, runDeletion])

  // ── 退出确认：主进程在删除进行中请求确认 ────────────────────────
  const replyQuitConfirm = useCallback((action: 'quit' | 'stay') => {
    const request = pendingQuitConfirm
    if (!request) return
    const reply: CleanupQuitConfirmReply = { taskId: request.taskId, action }
    void invoke(CLEANUP_CHANNELS.confirmQuit, reply)
      .catch(() => {
        // 回复失败时主进程会走超时兜底
      })
      .finally(() => {
        consumeQuitConfirmRequest()
      })
  }, [pendingQuitConfirm])

  const dismissNotice = useCallback(() => setNotice(null), [])

  return {
    stagedRows,
    stagedCount: paths.length,
    addDroppedFiles,
    pickPaths,
    removePath,
    clearPaths,
    dirNames,
    setDirNames,
    addDirNames,
    removeDirName: removeDirNameItem,
    toggleDirName: toggleDirNameItem,
    clearDirNames,
    activeDirNames,
    deepScan,
    setDeepScan,
    settings,
    updateSettings,
    commonDirNames: settings.commonDirNames,
    addCommonDirName,
    removeCommonDirName,
    scanning,
    scanProgress,
    scanError,
    scanCanceled: scan?.canceled === true,
    cancelScan,
    rescan,
    matchRows,
    setAbnormalReasons: scan?.setAbnormalReasons ?? [],
    setAcknowledged,
    acknowledgeSet,
    excludeMatch,
    includeMatch,
    acknowledgeMatch,
    unacknowledgeMatch,
    skipExtEnabled,
    setSkipExtEnabled,
    skipExtRestartOpen,
    confirmSkipExtRestart,
    cancelSkipExtRestart,
    extensionRows,
    selectedExts,
    toggleExt,
    addCustomExt,
    removeCustomExt,
    skipCombos: settings.skipCombos,
    saveSkipCombo,
    applySkipCombo,
    deleteSkipCombo,
    permanent,
    setPermanent,
    gate,
    totals,
    confirmOpen,
    setConfirmOpen,
    startExecution,
    cancelExecution,
    phase,
    execItems,
    progress: progressSummary,
    runError,
    quitConfirm: pendingQuitConfirm,
    replyQuitConfirm,
    result,
    summary,
    resultPermanent: lastRun?.permanent ?? permanent,
    retryFailed,
    notice,
    dismissNotice,
    appInfo,
  }
}
