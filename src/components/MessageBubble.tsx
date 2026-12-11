import { memo, useState } from 'react'
import { AlertCircle, ChevronDown, FileText, RotateCcw, TriangleAlert, Zap } from 'lucide-react'
import { MarkdownView } from './MarkdownView'
import type { Message } from '../lib/types'

interface Props {
  message: Message
  streaming?: boolean
  onRetry?: () => void
}

export const MessageBubble = memo(function MessageBubble({ message, streaming, onRetry }: Props) {
  const [showReasoning, setShowReasoning] = useState(false)
  const isUser = message.role === 'user'

  if (isUser) {
    return (
      <div className="animate-rise flex flex-col items-end gap-1.5 pl-10">
        {message.attachments?.length ? (
          <div className="flex max-w-full flex-wrap justify-end gap-1.5">
            {message.attachments.map((file) =>
              file.kind === 'image' && file.data ? (
                <img
                  key={file.id}
                  src={file.data}
                  alt={file.name}
                  className="max-h-40 rounded-xl object-cover ring-1 ring-white/10"
                />
              ) : (
                <span
                  key={file.id}
                  className="flex max-w-[13rem] items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.05] px-2 py-1 text-[11px]"
                >
                  <FileText className="size-3 shrink-0 text-muted-foreground" />
                  <span className="truncate">{file.name}</span>
                </span>
              ),
            )}
          </div>
        ) : null}

        {message.content ? (
          <div className="max-w-full rounded-[20px] rounded-br-[7px] bg-[var(--bubble-user)] px-3.5 py-2.5 text-[15px] leading-[1.6] break-words whitespace-pre-wrap ring-1 ring-white/[0.06]">
            {message.content}
          </div>
        ) : null}
      </div>
    )
  }

  const thinkingOnly = streaming && !message.content && Boolean(message.reasoning)
  const reasoningVisible = showReasoning || thinkingOnly

  return (
    <div className="animate-rise flex gap-2.5">
      <div className="brand-gradient mt-[2px] flex size-7 shrink-0 items-center justify-center rounded-[9px] shadow-[0_0_18px_-6px_rgba(124,92,255,0.9)]">
        <Zap className="size-[15px] text-white" fill="currentColor" strokeWidth={0} />
      </div>

      <div className="min-w-0 flex-1 pt-0.5">
        {message.reasoning ? (
          <div className="mb-2">
            <button
              type="button"
              onClick={() => setShowReasoning((v) => !v)}
              className="flex min-h-8 items-center gap-1.5 text-[12px] font-medium text-muted-foreground transition hover:text-foreground"
            >
              <ChevronDown
                className={`size-3 transition-transform ${reasoningVisible ? 'rotate-180' : ''}`}
              />
              <span className={thinkingOnly ? 'sheen-text' : undefined}>
                {thinkingOnly ? 'Thinking' : reasoningVisible ? 'Reasoning' : 'Reasoned for a moment'}
              </span>
            </button>

            {reasoningVisible ? (
              <div className="mt-1.5 max-h-56 overflow-y-auto border-l border-white/10 pl-2.5 text-[12.5px] leading-relaxed whitespace-pre-wrap text-muted-foreground">
                {message.reasoning}
              </div>
            ) : null}
          </div>
        ) : null}

        {message.content ? <MarkdownView source={message.content} /> : null}

        {streaming && !message.content && !message.reasoning ? (
          <div className="thinking-dots flex items-center gap-1 py-1.5">
            <span className="size-1.5 rounded-full bg-muted-foreground" />
            <span className="size-1.5 rounded-full bg-muted-foreground" />
            <span className="size-1.5 rounded-full bg-muted-foreground" />
          </div>
        ) : null}

        {streaming && message.content ? (
          <span className="ml-0.5 inline-block h-4 w-[2px] translate-y-0.5 animate-pulse rounded-full bg-primary align-middle" />
        ) : null}

        {message.error ? (
          <div className="mt-2 rounded-xl border border-destructive/25 bg-destructive/[0.08] px-3 py-2.5">
            <div className="flex items-start gap-2 text-[13px] leading-snug text-destructive">
              <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
              <div className="min-w-0 flex-1 break-words">{message.error}</div>
            </div>
            {onRetry ? (
              <button
                type="button"
                onClick={onRetry}
                className="mt-2 flex min-h-8 items-center gap-1.5 rounded-lg bg-destructive/15 px-2.5 text-[12px] font-medium text-destructive transition active:scale-95"
              >
                <RotateCcw className="size-3" /> Try again
              </button>
            ) : null}
          </div>
        ) : null}

        {message.notice ? (
          <div className="mt-2 rounded-xl border border-amber-500/25 bg-amber-500/[0.08] px-3 py-2.5">
            <div className="flex items-start gap-2 text-[13px] leading-snug text-amber-400">
              <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
              <div className="min-w-0 flex-1 break-words">{message.notice}</div>
            </div>
            {onRetry ? (
              <button
                type="button"
                onClick={onRetry}
                className="mt-2 flex min-h-8 items-center gap-1.5 rounded-lg bg-amber-500/15 px-2.5 text-[12px] font-medium text-amber-400 transition active:scale-95"
              >
                <RotateCcw className="size-3" /> Try again
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  )
})
