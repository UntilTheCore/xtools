/**
 * Windows 关机命令的纯逻辑（主进程调度器与单元测试共用）。
 * 不依赖 Electron / DOM。
 */

/** Windows 错误码 1271（ERROR_MACHINE_LOCKED）：计算机已锁定，必须使用强制选项才能关机 */
export const WINDOWS_ERROR_MACHINE_LOCKED = 1271

/** 生成 Windows `shutdown.exe` 参数：`/s /t 0`，强制模式追加 `/f` */
export function buildWindowsShutdownArgs(force: boolean): string[] {
  return force ? ['/s', '/t', '0', '/f'] : ['/s', '/t', '0']
}

/** 未开启强制模式时因锁屏被拒绝，需要带 `/f` 重试 */
export function shouldRetryShutdownWithForce(force: boolean, exitCode: number | null): boolean {
  return !force && exitCode === WINDOWS_ERROR_MACHINE_LOCKED
}
