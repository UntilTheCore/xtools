import { useEffect } from 'react'
import { CLEANUP_CHANNELS, type CleanupQuitConfirmRequest } from '@shared/cleanup-ipc'
import { SHUTDOWN_CHANNELS } from '@shared/shutdown-ipc'
import { requestQuitConfirm } from '@/features/cleanup/quitConfirmRequest'
import { requestCancelDialog } from '@/features/system-tools/cancelDialogRequest'
import { invoke, subscribe } from '@/lib/ipc'
import { Sidebar } from './Sidebar'
import { StatusBar } from './StatusBar'
import { Workspace } from './Workspace'
import { navigate, useNav } from './nav'

export function AppShell() {
  const { active } = useNav()

  useEffect(() => {
    // 托盘菜单点击"取消定时关机"：切到系统工具页并打开应用内取消确认弹窗
    const unsubscribeCancel = subscribe(SHUTDOWN_CHANNELS.openCancelDialog, () => {
      navigate('system-tools')
      requestCancelDialog()
    })
    // 删除进行中退出应用：切到清理页并展示退出确认弹窗
    const unsubscribeQuit = subscribe<CleanupQuitConfirmRequest>(
      CLEANUP_CHANNELS.openQuitConfirm,
      (request) => {
        navigate('cleanup')
        requestQuitConfirm(request)
      },
    )
    void invoke(SHUTDOWN_CHANNELS.rendererReady).catch(() => {
      // 通知失败不影响页面正常使用
    })
    return () => {
      unsubscribeCancel()
      unsubscribeQuit()
    }
  }, [])

  return (
    <div className="flex h-full flex-col bg-bg text-fg">
      <div className="flex min-h-0 flex-1">
        <Sidebar />
        <div className="flex min-w-0 flex-1 flex-col">
          <Workspace active={active} />
        </div>
      </div>
      <StatusBar />
    </div>
  )
}
