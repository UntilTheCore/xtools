import { useEffect, useState } from 'react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { HistoryIcon, SettingsIcon } from '@/components/icons'
import { formatBytes, formatCount } from '@/lib/format'
import { AbnormalPanel } from './AbnormalPanel'
import { AdvancedSettingsDialog } from './advanced/AdvancedSettingsDialog'
import { AuditLogDialog } from './AuditLogDialog'
import { START_BLOCK_LABELS } from './cleanup-model'
import { ConfirmDialog } from './ConfirmDialog'
import { DirNamePanel } from './DirNamePanel'
import { ExecutionPanel } from './ExecutionPanel'
import { QuitConfirmDialog } from './QuitConfirmDialog'
import { ResultPanel } from './ResultPanel'
import { SkipExtPanel } from './SkipExtPanel'
import { StagingPanel } from './StagingPanel'
import { useCleanupFlow } from './useCleanupFlow'
import { usePrefersReducedMotion } from './usePrefersReducedMotion'

/** 文件清理页：拖入 / 选择路径 → 可选目录名过滤 → 异常确认 → 二次确认 → 执行 → 结果。 */
export function CleanupPage() {
  const flow = useCleanupFlow()
  const reducedMotion = usePrefersReducedMotion()
  const running = flow.phase === 'running'
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const [auditOpen, setAuditOpen] = useState(false)

  // 阻止把文件拖到窗口空白处时浏览器直接打开该文件
  useEffect(() => {
    const prevent = (event: DragEvent) => event.preventDefault()
    window.addEventListener('dragover', prevent)
    window.addEventListener('drop', prevent)
    return () => {
      window.removeEventListener('dragover', prevent)
      window.removeEventListener('drop', prevent)
    }
  }, [])

  const blockedHint =
    !flow.gate.canStart && flow.gate.reason && !running
      ? START_BLOCK_LABELS[flow.gate.reason]
      : null

  const scopeSummary =
    flow.totals.targetCount === 0
      ? null
      : flow.activeDirNames.length > 0
        ? `删除范围：${formatCount(flow.totals.targetCount)} 个匹配目录（内容不预扫）`
        : `删除范围：${formatCount(flow.totals.targetCount)} 项 · ${formatCount(flow.totals.fileCount)} 个文件 · ${formatBytes(flow.totals.totalBytes)}`

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs text-fg-muted">
          <span>
            {flow.activeDirNames.length > 0
              ? `仅删除名称为 ${flow.activeDirNames.join('、')} 的目录`
              : '删除待处理路径本身及其全部内容'}
          </span>
          {scopeSummary ? <span className="xt-num">{scopeSummary}</span> : null}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <div className="flex items-center gap-2">
            <Switch
              id="cleanup-permanent"
              checked={flow.permanent}
              disabled={running}
              onCheckedChange={flow.setPermanent}
            />
            <Label htmlFor="cleanup-permanent" className="font-normal">
              永久删除
            </Label>
          </div>
          <span aria-hidden="true" className="h-6 w-px shrink-0 bg-border" />
          <Button
            data-testid="cleanup-start"
            disabled={!flow.gate.canStart}
            onClick={() => flow.setConfirmOpen(true)}
          >
            开始执行
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-testid="cleanup-audit-log"
            disabled={running}
            onClick={() => setAuditOpen(true)}
          >
            <HistoryIcon size={16} />
            审计日志
          </Button>
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="高级设置"
                  data-testid="cleanup-advanced-settings"
                  disabled={running}
                  onClick={() => setAdvancedOpen(true)}
                >
                  <SettingsIcon size={18} />
                </Button>
              </TooltipTrigger>
              <TooltipContent>高级设置</TooltipContent>
            </Tooltip>
          </TooltipProvider>
        </div>
      </header>

      {blockedHint ? (
        <p className="text-xs text-fg-muted" data-testid="cleanup-start-hint">
          {blockedHint}
        </p>
      ) : null}

      {flow.notice ? (
        <Alert variant="warning">
          <AlertDescription className="flex items-center justify-between gap-2">
            <span>{flow.notice}</span>
            <Button variant="ghost" size="sm" onClick={flow.dismissNotice}>
              知道了
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="flex flex-col gap-4">
        <StagingPanel
          rows={flow.stagedRows}
          scanning={flow.scanning}
          disabled={running}
          reducedMotion={reducedMotion}
          onDropFiles={flow.addDroppedFiles}
          onPick={() => void flow.pickPaths()}
          onRemove={flow.removePath}
          onClear={flow.clearPaths}
        />

        {flow.execItems.length > 0 ? (
          <ExecutionPanel
            items={flow.execItems}
            phase={flow.phase}
            progress={flow.progress}
            onCancel={flow.cancelExecution}
            reducedMotion={reducedMotion}
          />
        ) : null}

        {flow.result && flow.summary ? (
          <ResultPanel
            result={flow.result}
            summary={flow.summary}
            permanent={flow.resultPermanent}
            appInfo={flow.appInfo}
            runError={flow.runError}
            retryDisabled={running}
            onRetry={flow.retryFailed}
            reducedMotion={reducedMotion}
          />
        ) : null}
      </div>

      <DirNamePanel
        dirNames={flow.dirNames}
        activeDirNames={flow.activeDirNames}
        onAddDirNames={flow.addDirNames}
        onRemoveDirName={flow.removeDirName}
        onToggleDirName={flow.toggleDirName}
        onClearDirNames={flow.clearDirNames}
        deepScan={flow.deepScan}
        onDeepScanChange={flow.setDeepScan}
        commonDirNames={flow.commonDirNames}
        onAddCommon={flow.addCommonDirName}
        scanning={flow.scanning}
        scanProgress={flow.scanProgress}
        scanError={flow.scanError}
        scanCanceled={flow.scanCanceled}
        matchCount={flow.matchRows.length}
        onCancelScan={flow.cancelScan}
        onRescan={flow.rescan}
        disabled={running}
        reducedMotion={reducedMotion}
      />

      {flow.activeDirNames.length > 0 ? (
        <AbnormalPanel
          rows={flow.matchRows}
          setReasons={flow.setAbnormalReasons}
          setAcknowledged={flow.setAcknowledged}
          onAcknowledgeSet={flow.acknowledgeSet}
          onExclude={flow.excludeMatch}
          onInclude={flow.includeMatch}
          onAcknowledge={flow.acknowledgeMatch}
          onUnacknowledge={flow.unacknowledgeMatch}
          disabled={running}
          reducedMotion={reducedMotion}
        />
      ) : null}

      <SkipExtPanel
        rows={flow.extensionRows}
        selected={flow.selectedExts}
        onToggle={flow.toggleExt}
        onAddCustom={flow.addCustomExt}
        onRemoveCustom={flow.removeCustomExt}
        combos={flow.skipCombos}
        onSaveCombo={flow.saveSkipCombo}
        onApplyCombo={flow.applySkipCombo}
        onDeleteCombo={flow.deleteSkipCombo}
        enabled={flow.skipExtEnabled}
        onEnabledChange={flow.setSkipExtEnabled}
        restartAskOpen={flow.skipExtRestartOpen}
        onRestartConfirm={flow.confirmSkipExtRestart}
        onRestartCancel={flow.cancelSkipExtRestart}
        permanent={flow.permanent}
        contentSkipped={flow.activeDirNames.length > 0}
        disabled={running}
        reducedMotion={reducedMotion}
      />

      <AdvancedSettingsDialog
        open={advancedOpen}
        onOpenChange={setAdvancedOpen}
        settings={flow.settings}
        onUpdate={flow.updateSettings}
        onPermanentChange={flow.setPermanent}
      />

      <AuditLogDialog open={auditOpen} onOpenChange={setAuditOpen} />

      <QuitConfirmDialog
        request={flow.quitConfirm}
        onReply={flow.replyQuitConfirm}
        reducedMotion={reducedMotion}
      />

      <ConfirmDialog
        open={flow.confirmOpen}
        onOpenChange={flow.setConfirmOpen}
        targetCount={flow.totals.targetCount}
        fileCount={flow.totals.fileCount}
        totalBytes={flow.totals.totalBytes}
        dirNames={flow.activeDirNames}
        permanent={flow.permanent}
        onPermanentChange={flow.setPermanent}
        onConfirm={flow.startExecution}
        reducedMotion={reducedMotion}
      />
    </div>
  )
}
