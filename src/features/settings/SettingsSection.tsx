import type { ReactNode } from 'react'
import { Section } from '@/components/ui/section'

interface SettingsSectionProps {
  title: string
  description?: string
  actions?: ReactNode
  children: ReactNode
}

/** 设置页分区外壳：与其它页面共用 Section 的标题行 + 分割线布局。 */
export function SettingsSection({ title, description, actions, children }: SettingsSectionProps) {
  return (
    <Section title={title} description={description} actions={actions}>
      {children}
    </Section>
  )
}
