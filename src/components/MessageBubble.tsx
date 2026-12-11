import { memo, useState } from 'react'
import { AlertCircle, ChevronDown, RotateCcw, Sparkles, TriangleAlert } from 'lucide-react'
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
      <div className="flex justify-end pl-8">
        <div className="max-w-full rounded-2xl rounded-br-md bg-primary px-3.5 py-2.5 text-[15px] leading-relaxed whitespace-pre-wrap break-words text-primary-foreground">
          {message.content}
        </div>
      </div>
    )
  }

  const thinkingOnly = streaming && !message.content && Boolean(message.reasoning)
  const reasoningVisible = showReasoning || thinkingOnly

  return (
    <div className="flex gap-2.5">
      <div className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-violet-500 to-indigo-600 text-white shadow-sm">
        <Sparkles className="size-4" />
      </div>
      <div className="min-w-0 flex-1 pt-0.5">
        {message.reasoning ? (
          <div className="mb-2">
            <button
              type="button"
              onClick={() => setShowReasoning((v) => !v)}
              className="flex min-h-9 items-center gap-1 text-[11.5px] font-medium text-muted-foreground transition hover:text-foreground"
            >
              <ChevronDown className={`size-3 transition-transform ${reasoningVisible ? 'rotate-180' : ''}`} />
              {thinkingOnly ? 'Thinking…' : reasoningVisible ? 'Hide reasoning' : 'Show reasoning'}
            </button>
            {reasoningVisible ? (
              <div className="mt-1 max-h-56 overflow-y-auto border-l-2 border-border pl-2.5 text-[12.5px] leading-relaxed text-muted-foreground whitespace-pre-wrap">
                {message.reasoning}
              </div>
            ) : null}
          </div>
        ) : null}

        {message.content ? <MarkdownView source={message.content} /> : null}

        {streaming && !message.content && !message.reasoning ? (
          <div className="flex gap-1 py-1.5">
            <span className="size-1.5 animate-bounce rounded-full bg-muted-foreground [animation-delay:-0.3s]" />
            <span className="size-1.5 animate-bounce rounded-full bg-muted-foreground [animation-delay:-0.15s]" />
            <span className="size-1.5 animate-bounce rounded-full bg-muted-foreground" />
          </div>
        ) : null}

        {streaming && message.content ? (
          <span className="ml-0.5 inline-block h-4 w-[2px] translate-y-0.5 animate-pulse bg-foreground/70 align-middle" />
        ) : null}

        {message.error ? (
          <div className="mt-2 flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-2.5 py-2 text-[13px] text-destructive">
            <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
            <div className="min-w-0 flex-1">
              <div className="break-words">{message.error}</div>
              {onRetry ? (
                <button
                  type="button"
                  onClick={onRetry}
                  className="mt-1.5 flex min-h-9 items-center gap-1.5 rounded-lg bg-destructive/15 px-2.5 text-[12px] font-medium text-destructive transition active:scale-95"
                >
                  <RotateCcw className="size-3" /> Try again
                </button>
              ) : null}
            </div>
          </div>
        ) : null}

        {message.notice ? (
          <div className="mt-2 flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-2 text-[13px] text-amber-600 dark:text-amber-400">
            <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
            <div className="min-w-0 flex-1">
              <div className="break-words">{message.notice}</div>
              {onRetry ? (
                <button
                  type="button"
                  onClick={onRetry}
                  className="mt-1.5 flex min-h-9 items-center gap-1.5 rounded-lg bg-amber-500/15 px-2.5 text-[12px] font-medium transition active:scale-95"
                >
                  <RotateCcw className="size-3" /> Try again
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  )
})
