import { useEffect, useRef, useState } from 'react'
import { ArrowUp, ChevronDown, FileText, Plus, Square, X } from 'lucide-react'
import type { Attachment } from '../lib/types'

interface Props {
  streaming: boolean
  disabled?: boolean
  modelName?: string
  attachments: Attachment[]
  onOpenAttach: () => void
  onRemoveAttachment: (id: string) => void
  onSend: (text: string) => void
  onStop: () => void
}

export function Composer({
  streaming,
  disabled,
  modelName,
  attachments,
  onOpenAttach,
  onRemoveAttachment,
  onSend,
  onStop,
}: Props) {
  const [value, setValue] = useState('')
  const ref = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`
  }, [value])

  const submit = () => {
    const text = value.trim()
    if ((!text && !attachments.length) || streaming || disabled) return
    setValue('')
    onSend(text)
  }

  const canSend = (Boolean(value.trim()) || attachments.length > 0) && !streaming && !disabled

  return (
    <div className="shrink-0 bg-gradient-to-t from-background via-background to-transparent px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
      <div className="rounded-[24px] border border-white/[0.09] bg-[var(--surface-1)] px-2 pt-2 pb-1.5 shadow-[0_10px_30px_-14px_rgba(0,0,0,0.9)] transition-colors focus-within:border-white/[0.18]">
        {attachments.length ? (
          <div className="mb-1.5 flex flex-wrap gap-1.5 px-1">
            {attachments.map((file) =>
              file.kind === 'image' && file.data ? (
                <div key={file.id} className="relative">
                  <img
                    src={file.data}
                    alt={file.name}
                    className="size-16 rounded-xl object-cover ring-1 ring-white/10"
                  />
                  <button
                    type="button"
                    aria-label={`Remove ${file.name}`}
                    onClick={() => onRemoveAttachment(file.id)}
                    className="absolute -top-1.5 -right-1.5 grid size-5 place-items-center rounded-full bg-black/80 text-white ring-1 ring-white/20"
                  >
                    <X className="size-3" />
                  </button>
                </div>
              ) : (
                <span
                  key={file.id}
                  className="flex max-w-[13rem] items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.05] py-1 pr-1 pl-2 text-[11px]"
                >
                  <FileText className="size-3 shrink-0 text-muted-foreground" />
                  <span className="truncate">{file.name}</span>
                  <button
                    type="button"
                    aria-label={`Remove ${file.name}`}
                    onClick={() => onRemoveAttachment(file.id)}
                    className="grid size-4 shrink-0 place-items-center rounded-full text-muted-foreground hover:text-foreground"
                  >
                    <X className="size-2.5" />
                  </button>
                </span>
              ),
            )}
          </div>
        ) : null}

        <textarea
          ref={ref}
          rows={1}
          value={value}
          disabled={disabled}
          placeholder={disabled ? 'Waiting for the server…' : 'Message Shogo…'}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              submit()
            }
          }}
          className="max-h-[140px] w-full resize-none bg-transparent px-2 py-1 text-[16px] leading-[1.5] outline-none placeholder:text-muted-foreground/70 disabled:opacity-60"
        />

        <div className="mt-0.5 flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center">
            <button
              type="button"
              onClick={onOpenAttach}
              aria-label="Attach a file or change model"
              className="grid size-9 shrink-0 place-items-center rounded-full text-muted-foreground transition hover:bg-white/[0.06] hover:text-foreground active:scale-95"
            >
              <Plus className="size-5" />
            </button>
            <button
              type="button"
              onClick={onOpenAttach}
              aria-label={`Model: ${modelName ?? 'Auto'}`}
              className="flex min-h-8 min-w-0 items-center gap-1 rounded-full px-1.5 text-[12px] font-medium text-muted-foreground transition active:scale-95 hover:text-foreground"
            >
              <span className="brand-gradient size-1.5 shrink-0 rounded-full" />
              <span className="truncate">{modelName ?? 'Auto'}</span>
              <ChevronDown className="size-3 shrink-0 opacity-70" />
            </button>
          </div>

          {streaming ? (
            <button
              type="button"
              onClick={onStop}
              aria-label="Stop generating"
              className="flex size-9 shrink-0 items-center justify-center rounded-full border border-white/12 bg-white/[0.06] text-foreground transition active:scale-95"
            >
              <Square className="size-3 fill-current" />
            </button>
          ) : (
            <button
              type="button"
              onClick={submit}
              disabled={!canSend}
              aria-label="Send message"
              className="brand-gradient flex size-9 shrink-0 items-center justify-center rounded-full text-white shadow-[0_6px_18px_-6px_rgba(124,92,255,0.9)] transition active:scale-95 disabled:opacity-30 disabled:shadow-none"
            >
              <ArrowUp className="size-[18px]" strokeWidth={2.5} />
            </button>
          )}
        </div>
      </div>

      <p className="mt-1 text-center text-[10.5px] leading-none text-muted-foreground/60">
        Shogo can make mistakes — check important info.
      </p>
    </div>
  )
}
