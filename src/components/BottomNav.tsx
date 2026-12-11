import { Bell, Home, MessageSquare, MoreHorizontal } from 'lucide-react'
import { cn } from '@/lib/cn'

export type Tab = 'home' | 'chats' | 'alerts' | 'more'

const ITEMS = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'chats', label: 'Chats', icon: MessageSquare },
  { id: 'alerts', label: 'Alerts', icon: Bell },
  { id: 'more', label: 'More', icon: MoreHorizontal },
] as const

interface Props {
  tab: Tab
  unread: number
  onChange: (tab: Tab) => void
}

export function BottomNav({ tab, unread, onChange }: Props) {
  return (
    <nav className="pb-safe shrink-0 border-t border-white/[0.06] bg-background/95 backdrop-blur-xl">
      <div className="mx-auto flex max-w-lg items-center justify-around px-2 py-1">
        {ITEMS.map((item) => {
          const active = tab === item.id
          const Icon = item.icon
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onChange(item.id)}
              aria-label={item.label}
              aria-current={active ? 'page' : undefined}
              className="flex min-h-11 flex-1 items-center justify-center"
            >
              <span
                className={cn(
                  'flex items-center gap-1.5 rounded-full px-3 py-1.5 transition-all active:scale-95',
                  active ? 'bg-primary/15 text-primary' : 'text-muted-foreground',
                )}
              >
                <span className="relative">
                  <Icon className="size-[19px]" />
                  {item.id === 'alerts' && unread > 0 ? (
                    <span className="absolute -top-0.5 -right-0.5 size-1.5 rounded-full bg-destructive ring-2 ring-background" />
                  ) : null}
                </span>
                {active ? <span className="text-[11.5px] font-medium">{item.label}</span> : null}
              </span>
            </button>
          )
        })}
      </div>
    </nav>
  )
}
