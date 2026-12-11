import { useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { Sheet, SheetContent } from './ui/sheet'

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  version: string
  modelName: string
  apiBase: string
}

export function AboutSheet({ open, onOpenChange, version, modelName, apiBase }: Props) {
  const [copied, setCopied] = useState(false)

  const copyServer = async () => {
    try {
      await navigator.clipboard.writeText(apiBase || location.origin)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      setCopied(false)
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="gap-3 pb-7">
        <div className="mx-auto h-1 w-10 shrink-0 rounded-full bg-white/15" />
        <div className="brand-gradient grid size-12 place-items-center rounded-2xl shadow-[0_0_24px_-8px_rgba(124,92,255,0.9)]">
          <span className="text-[19px] font-bold text-white">S</span>
        </div>
        <div>
          <div className="text-[16px] font-semibold">Shogo AI</div>
          <div className="text-[12px] text-muted-foreground">Version {version} · Android</div>
        </div>

        <div className="mt-1 divide-y divide-white/[0.06] rounded-xl border border-white/[0.07]">
          <div className="flex items-center justify-between px-3 py-2.5 text-[12.5px]">
            <span className="text-muted-foreground">Model</span>
            <span className="font-medium">{modelName}</span>
          </div>
          <div className="flex items-center justify-between gap-3 px-3 py-2.5 text-[12.5px]">
            <span className="shrink-0 text-muted-foreground">Server</span>
            <span className="truncate font-mono text-[11px]">
              {(apiBase || location.origin).replace(/^https?:\/\//, '')}
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void copyServer()}
          className="flex min-h-10 items-center justify-center gap-1.5 rounded-xl bg-white/[0.06] text-[12.5px] font-medium transition active:scale-95"
        >
          {copied ? <Check className="size-3.5 text-emerald-400" /> : <Copy className="size-3.5" />}
          {copied ? 'Copied' : 'Copy server URL'}
        </button>

        <p className="text-[11px] leading-relaxed text-muted-foreground/70">
          Chats are stored on this device only. Attachments are sent to the model with your message
          and are never kept on the server.
        </p>
      </SheetContent>
    </Sheet>
  )
}
