import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { formatElevationLabel } from './ports-logic'

export interface ElevationBannerProps {
  /** 当前是否已具备管理员 / root 权限；未知时为 null */
  elevated: boolean | null
  platform: NodeJS.Platform
  canRelaunchAsAdmin: boolean
  relaunching: boolean
  onRelaunch: () => void
}

/** 提权引导：Windows 以管理员身份重启，macOS 触发系统授权弹窗。 */
export function ElevationBanner({
  elevated,
  platform,
  canRelaunchAsAdmin,
  relaunching,
  onRelaunch,
}: ElevationBannerProps) {
  return (
    <Alert variant="warning">
      <AlertTitle>需要管理员权限</AlertTitle>
      <AlertDescription className="flex flex-col items-start gap-2">
        <span>结束该进程被拒绝访问。当前权限：{formatElevationLabel(elevated)}。</span>
        {platform === 'win32' ? (
          canRelaunchAsAdmin ? (
            <span className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="outline" disabled={relaunching} onClick={onRelaunch}>
                {relaunching ? '正在重启…' : '以管理员身份重启 xtools'}
              </Button>
              <span className="text-xs">重启后重新扫描端口并解除占用。</span>
            </span>
          ) : (
            <span>当前环境不支持以管理员身份重启。</span>
          )
        ) : null}
        {platform === 'darwin' ? (
          <span>macOS 会弹出系统授权窗口，请输入密码后重试。</span>
        ) : null}
      </AlertDescription>
    </Alert>
  )
}
