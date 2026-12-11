import { MessageSquarePlus, Trash2 } from 'lucide-react'
import type { Conversation } from '../lib/types'

function relative(timestamp: number): string {
  const diff = Date.now() - timestamp
  const mins = Math.round(diff / 60000)
  if (mins < 1) return 'now'
  if (mins < 60) return `${mins}m`
  const hours = Math.round(mins / 60)
  if (hours < 24) return `${hours}h`
  const days = Math.round(hours / 24)
  if (days < 7) return `${days}d`
  return new Date(timestamp).toLocaleDateString()
}

interface Props {
  conversations: Conversation[]
  activeId: string | null
  onSelect: (id: string) => void
  onNew: () => void
  onDelete: (id: string) => void
}

export function ChatsScreen({ conversations, activeId, onSelect, onNew, onDelete }: Props) {
  return (
    <div className="mx-auto w-full max-w-lg px-4 pt-3 pb-6">
      <div className="flex items-center justify-between">
        <h1 className="text-[26px] font-semibold tracking-[-0.02em]">Chats</h1>
        <button
          type="button"
          onClick={onNew}
          className="flex min-h-9 items-center gap-1.5 rounded-full bg-white/[0.06] px-3 text-[12.5px] font-medium text-foreground transition active:scale-95"
        >
          <MessageSquarePlus className="size-4" /> New
        </button>
      </div>

      {conversations.length === 0 ? (
        <div className="mt-16 flex flex-col items-center text-center">
          <div className="grid size-14 place-items-center rounded-2xl border border-white/[0.07] bg-[var(--surface-1)]">
            <MessageSquarePlus className="size-6 text-muted-foreground" />
          </div>
          <p className="mt-3 text-[14px] font-medium">No chats yet</p>
          <p className="mt-1 max-w-[15rem] text-[12.5px] leading-relaxed text-muted-foreground">
            Start a conversation and it will appear here.
          </p>
        </div>
      ) : (
        <div className="mt-3 divide-y divide-white/[0.05]">
          {conversations.map((convo) => {
            const last = convo.messages[convo.messages.length - 1]
            const active = convo.id === activeId
            return (
              <div key={convo.id} className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => onSelect(convo.id)}
                  className="flex min-w-0 flex-1 items-center gap-3 py-3 text-left transition active:opacity-70"
                >
                  <span className="min-w-0 flex-1">
                    <span
                      className={`block truncate text-[14.5px] leading-tight ${active ? 'font-semibold text-primary' : 'font-medium'}`}
                    >
                      {convo.title}
                    </span>
                    <span className="mt-0.5 block truncate text-[12px] leading-tight text-muted-foreground">
                      {last?.content?.replace(/\s+/g, ' ').slice(0, 70) || 'No messages yet'}
                    </span>
                  </span>
                  <span className="shrink-0 text-[11px] text-muted-foreground/70">
                    {relative(convo.updatedAt)}
                  </span>
                </button>
                <button
                  type="button"
                  aria-label={`Delete ${convo.title}`}
                  onClick={() => onDelete(convo.id)}
                  className="grid size-9 shrink-0 place-items-center rounded-lg text-muted-foreground/60 transition hover:bg-white/[0.06] hover:text-destructive active:scale-95"
                >
                  <Trash2 className="size-4" />
                </button>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
