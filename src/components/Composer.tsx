import { useEffect, useRef, useState } from 'react'
import { ArrowUp, ChevronDown, Square } from 'lucide-react'

interface Props {
  streaming: boolean
  disabled?: boolean
  modelName?: string
  onOpenSettings?: () => void
  onSend: (text: string) => void
  onStop: () => void
}

export function Composer({
  streaming,
  disabled,
  modelName,
  onOpenSettings,
  onSend,
  onStop,
}: Props) {
  const [value, setValue] = useState('')
  const ref = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 148)}px`
  }, [value])

  const submit = () => {
    const text = value.trim()
    if (!text || streaming || disabled) return
    setValue('')
    onSend(text)
  }

  const canSend = Boolean(value.trim()) && !streaming && !disabled

  return (
    <div className="shrink-0 bg-gradient-to-t from-background via-background to-transparent px-3 pt-2 pb-[max(0.6rem,env(safe-area-inset-bottom))]">
      <div className="rounded-[24px] border border-white/[0.09] bg-[var(--surface-1)] px-2 pt-2 pb-1.5 shadow-[0_10px_30px_-14px_rgba(0,0,0,0.9)] transition-colors focus-within:border-white/[0.18]">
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
          className="max-h-[148px] w-full resize-none bg-transparent px-2 py-1 text-[16px] leading-[1.5] outline-none placeholder:text-muted-foreground/70 disabled:opacity-60"
        />

        <div className="mt-0.5 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onOpenSettings}
            aria-label={`Model: ${modelName ?? 'choose a model'}`}
            className="flex min-h-8 min-w-0 items-center gap-1 rounded-full px-2 text-[12px] font-medium text-muted-foreground transition active:scale-95 hover:text-foreground"
          >
            <span className="brand-gradient size-1.5 shrink-0 rounded-full" />
            <span className="truncate">{modelName ?? 'Choose model'}</span>
            <ChevronDown className="size-3 shrink-0 opacity-70" />
          </button>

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

      <p className="mt-1.5 text-center text-[10.5px] leading-none text-muted-foreground/60">
        Shogo can make mistakes — check important info.
      </p>
    </div>
  )
}
