import { MessageSquare, Plus, Trash2 } from 'lucide-react'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Button } from '@/components/ui/button'
import type { Conversation } from '../lib/types'

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  conversations: Conversation[]
  activeId: string | null
  onSelect: (id: string) => void
  onNew: () => void
  onDelete: (id: string) => void
}

function when(ts: number): string {
  const diff = Date.now() - ts
  const mins = Math.floor(diff / 60000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  if (days < 7) return `${days}d ago`
  return new Date(ts).toLocaleDateString()
}

export function ConversationsSheet({
  open,
  onOpenChange,
  conversations,
  activeId,
  onSelect,
  onNew,
  onDelete,
}: Props) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="left" className="flex w-full max-w-full flex-col p-0 sm:max-w-sm">
        <SheetHeader className="border-b border-border px-4 py-3">
          <SheetTitle className="text-left text-base">Chats</SheetTitle>
        </SheetHeader>

        <div className="px-3 py-2.5">
          <Button
            className="w-full justify-start gap-2"
            onClick={() => {
              onNew()
              onOpenChange(false)
            }}
          >
            <Plus className="size-4" /> New chat
          </Button>
        </div>

        <div className="flex-1 overflow-y-auto px-2 pb-4">
          {conversations.length === 0 ? (
            <div className="flex flex-col items-center gap-2 px-4 py-10 text-center text-sm text-muted-foreground">
              <MessageSquare className="size-6 opacity-50" />
              No chats yet. Your conversations show up here.
            </div>
          ) : (
            conversations.map((conversation) => (
              <div
                key={conversation.id}
                className={`group flex items-center gap-1 rounded-lg px-2 py-1.5 ${
                  conversation.id === activeId ? 'bg-accent' : 'hover:bg-accent/60'
                }`}
              >
                <button
                  type="button"
                  className="min-w-0 flex-1 text-left"
                  onClick={() => {
                    onSelect(conversation.id)
                    onOpenChange(false)
                  }}
                >
                  <div className="truncate text-[13.5px] font-medium">{conversation.title}</div>
                  <div className="truncate text-[11.5px] text-muted-foreground">
                    {conversation.messages.length} messages · {when(conversation.updatedAt)}
                  </div>
                </button>
                <button
                  type="button"
                  aria-label="Delete chat"
                  onClick={() => onDelete(conversation.id)}
                  className="shrink-0 rounded-md p-1.5 text-muted-foreground opacity-60 transition hover:bg-destructive/10 hover:text-destructive group-hover:opacity-100"
                >
                  <Trash2 className="size-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </SheetContent>
    </Sheet>
  )
}
