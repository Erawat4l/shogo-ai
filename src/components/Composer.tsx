import { useEffect, useRef, useState } from 'react'
import { ArrowUp, Square } from 'lucide-react'

interface Props {
  streaming: boolean
  disabled?: boolean
  onSend: (text: string) => void
  onStop: () => void
}

export function Composer({ streaming, disabled, onSend, onStop }: Props) {
  const [value, setValue] = useState('')
  const ref = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`
  }, [value])

  const submit = () => {
    const text = value.trim()
    if (!text || streaming || disabled) return
    setValue('')
    onSend(text)
  }

  return (
    <div className="border-t border-border/70 bg-background/95 px-3 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur">
      <div className="flex items-end gap-2 rounded-2xl border border-border bg-card px-2.5 py-2 shadow-sm focus-within:border-foreground/25">
        <textarea
          ref={ref}
          rows={1}
          value={value}
          disabled={disabled}
          placeholder={disabled ? 'Connect to the server to start' : 'Message Shogo AI…'}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              submit()
            }
          }}
          className="max-h-40 flex-1 resize-none bg-transparent py-1 text-[16px] leading-relaxed outline-none placeholder:text-muted-foreground disabled:opacity-60"
        />
        {streaming ? (
          <button
            type="button"
            onClick={onStop}
            aria-label="Stop generating"
            className="mb-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl border border-border bg-card text-foreground transition active:scale-95"
          >
            <Square className="size-3 fill-current" />
          </button>
        ) : (
          <button
            type="button"
            onClick={submit}
            disabled={!value.trim() || disabled}
            aria-label="Send message"
            className="mb-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground transition active:scale-95 disabled:opacity-35"
          >
            <ArrowUp className="size-4.5" />
          </button>
        )}
      </div>
    </div>
  )
}
