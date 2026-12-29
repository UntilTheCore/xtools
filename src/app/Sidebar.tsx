import { cn } from '@/lib/utils'
import { NAV_ITEMS, navigate, useNav } from './nav'
import { AppLogo } from '@/components/icons'

export function Sidebar() {
  const { active } = useNav()

  return (
    <aside className="flex w-14 shrink-0 flex-col border-r border-border bg-surface-muted md:w-56">
      <div className="flex h-14 shrink-0 items-center gap-2 border-b border-border px-2 md:px-4">
        <AppLogo size={22} className="mx-auto md:mx-0" />
        <span className="hidden text-sm font-semibold tracking-tight text-fg md:inline">xtools</span>
        <span className="ml-auto hidden text-[11px] text-fg-muted lg:inline">开发工具箱</span>
      </div>

      <nav aria-label="功能页面" className="flex flex-1 flex-col gap-0.5 p-1.5 md:p-2">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon
          const isActive = item.id === active
          return (
            <button
              key={item.id}
              type="button"
              title={`${item.label} · ${item.description}`}
              aria-current={isActive ? 'page' : undefined}
              onClick={() => navigate(item.id)}
              className={cn(
                'group relative flex items-center gap-2.5 rounded-md px-2 py-2 text-left text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface-muted md:px-3',
                isActive
                  ? 'bg-surface text-fg shadow-sm'
                  : 'text-fg-muted hover:bg-surface/70 hover:text-fg',
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  'absolute inset-y-2 left-0 w-0.5 rounded-full bg-accent transition-opacity',
                  isActive ? 'opacity-100' : 'opacity-0',
                )}
              />
              <Icon
                size={18}
                className={cn('mx-auto shrink-0 md:mx-0', isActive ? 'text-accent-text' : undefined)}
              />
              <span className="hidden min-w-0 flex-col md:flex">
                <span className="leading-5 font-medium">{item.label}</span>
                <span className="truncate text-[11px] leading-4 text-fg-muted">
                  {item.description}
                </span>
              </span>
            </button>
          )
        })}
      </nav>
    </aside>
  )
}
