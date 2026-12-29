import { app, ipcMain } from 'electron'
import { auditLogPath, clearAudit, readAudit } from '../services/auditLog'
import { AUDIT_CHANNELS, type AuditEntry } from '../shared/audit-ipc'

function logFile(): string {
  return auditLogPath(app.getPath('userData'))
}

export function registerAuditIpc(): void {
  ipcMain.handle(AUDIT_CHANNELS.read, (_event, limit?: number): Promise<AuditEntry[]> =>
    readAudit(logFile(), limit),
  )
  ipcMain.handle(AUDIT_CHANNELS.clear, (): Promise<void> => clearAudit(logFile()))
}
