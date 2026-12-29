import { CleanupPage } from '@/features/cleanup/CleanupPage'
import { PortsPage } from '@/features/ports/PortsPage'
import { SettingsPage } from '@/features/settings/SettingsPage'
import { SystemToolsPage } from '@/features/system-tools/SystemToolsPage'
import type { NavId } from './nav'

export function Workspace({ active }: { active: NavId }) {
  return (
    <main className="xt-scroll min-h-0 flex-1 overflow-auto">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 px-3 py-4 sm:px-4 md:px-6 md:py-5">
        {active === 'cleanup' && <CleanupPage />}
        {active === 'ports' && <PortsPage />}
        {active === 'system-tools' && <SystemToolsPage />}
        {active === 'settings' && <SettingsPage />}
      </div>
    </main>
  )
}
