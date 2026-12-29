import { registerAppIpc } from './app'
import { registerAuditIpc } from './audit'
import { registerCleanupIpc } from './cleanup'
import { registerDialogIpc } from './dialog'
import { registerGracefulIpc } from './graceful'
import { registerPortsIpc } from './ports'
import { registerSettingsIpc } from './settings'
import { registerShutdownIpc } from './shutdown'

export function registerAllIpc(): void {
  registerSettingsIpc()
  registerDialogIpc()
  registerCleanupIpc()
  registerPortsIpc()
  registerShutdownIpc()
  registerGracefulIpc()
  registerAuditIpc()
  registerAppIpc()
}
