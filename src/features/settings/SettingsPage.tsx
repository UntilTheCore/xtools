import { AppearanceSection } from './AppearanceSection'
import { PrivilegeSection } from './PrivilegeSection'

/** 设置页：外观 / 权限。 */
export function SettingsPage() {
  return (
    <div className="flex flex-col gap-4">
      <AppearanceSection />
      <PrivilegeSection />
    </div>
  )
}
