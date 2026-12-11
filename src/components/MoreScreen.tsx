import { ChevronRight, Info, MessageSquare, Settings2, Wifi, Zap } from 'lucide-react'
import type { ComponentType } from 'react'

interface RowProps {
  icon: ComponentType<{ className?: string }>
  title: string
  subtitle: string
  onClick: () => void
}

function Row({ icon: Icon, title, subtitle, onClick }: RowProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center gap-3.5 px-1 py-3 text-left transition active:bg-white/[0.04]"
    >
      <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-white/[0.07] bg-[var(--surface-1)]">
        <Icon className="size-[18px] text-foreground/80" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[14.5px] font-medium leading-tight">{title}</span>
        <span className="mt-0.5 block text-[12px] leading-tight text-muted-foreground">
          {subtitle}
        </span>
      </span>
      <ChevronRight className="size-4 shrink-0 text-muted-foreground/60" />
    </button>
  )
}

interface Props {
  modelName: string
  version: string
  onOpenChats: () => void
  onOpenModels: () => void
  onOpenSettings: () => void
  onOpenAbout: () => void
}

export function MoreScreen({
  modelName,
  version,
  onOpenChats,
  onOpenModels,
  onOpenSettings,
  onOpenAbout,
}: Props) {
  return (
    <div className="mx-auto w-full max-w-lg px-4 pt-3 pb-6">
      <div className="flex items-start justify-between">
        <h1 className="text-[26px] font-semibold tracking-[-0.02em]">More</h1>
        <span className="brand-gradient mt-1 grid size-9 place-items-center rounded-full text-[15px] font-semibold text-white shadow-[0_0_20px_-6px_rgba(124,92,255,0.9)]">
          S
        </span>
      </div>

      <div className="mt-3 divide-y divide-white/[0.05]">
        <Row
          icon={MessageSquare}
          title="Chat history"
          subtitle="Every conversation on this device"
          onClick={onOpenChats}
        />
        <Row icon={Zap} title="Models" subtitle={modelName} onClick={onOpenModels} />
        <Row
          icon={Settings2}
          title="Settings"
          subtitle="Model, system prompt and identity"
          onClick={onOpenSettings}
        />
        <Row
          icon={Wifi}
          title="Connection"
          subtitle="Server URL and connection test"
          onClick={onOpenSettings}
        />
        <Row icon={Info} title="About" subtitle={`Shogo AI · ${version}`} onClick={onOpenAbout} />
      </div>

      <p className="mt-6 px-1 text-[11px] leading-relaxed text-muted-foreground/60">
        Shogo AI for Android. Chats are stored on this device only — the server never keeps your
        history.
      </p>
    </div>
  )
}
