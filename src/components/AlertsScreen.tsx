import { BellOff, Sparkles, Zap } from 'lucide-react'

interface Props {
  modelName: string
}

export function AlertsScreen({ modelName }: Props) {
  return (
    <div className="mx-auto w-full max-w-lg px-4 pt-3 pb-6">
      <h1 className="text-[26px] font-semibold tracking-[-0.02em]">Alerts</h1>
      <p className="mt-0.5 text-[12.5px] text-muted-foreground">
        Notifications from Shogo will appear here.
      </p>

      <div className="mt-14 flex flex-col items-center text-center">
        <div className="relative">
          <div className="brand-gradient animate-orb absolute inset-0 -z-10 rounded-full opacity-40 blur-2xl" />
          <div className="grid size-16 place-items-center rounded-[22px] border border-white/[0.07] bg-[var(--surface-1)]">
            <BellOff className="size-7 text-muted-foreground" />
          </div>
        </div>
        <p className="mt-4 text-[15px] font-medium">You’re all caught up</p>
        <p className="mt-1.5 max-w-[16rem] text-[12.5px] leading-relaxed text-muted-foreground">
          No alerts right now. When something needs your attention — a long reply finishing, a
          connection problem — it shows up here.
        </p>
      </div>

      <div className="mt-10 rounded-2xl border border-white/[0.07] bg-[var(--surface-1)] p-3.5">
        <div className="flex items-center gap-2 text-[12px] font-medium">
          <Zap className="size-3.5 text-primary" fill="currentColor" strokeWidth={0} />
          Current model
        </div>
        <div className="mt-1.5 flex items-center gap-1.5 text-[12.5px] text-muted-foreground">
          <Sparkles className="size-3" />
          {modelName}
        </div>
      </div>
    </div>
  )
}
