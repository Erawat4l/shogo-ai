import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Download, Loader2, PanelLeft, Plus, RefreshCw, Settings2, Sparkles } from 'lucide-react'
import { Composer } from './components/Composer'
import { ConversationsSheet } from './components/ConversationsSheet'
import { MessageBubble } from './components/MessageBubble'
import { SettingsSheet } from './components/SettingsSheet'
import { fetchModels, streamChat } from './lib/api'
import {
  loadActiveId,
  loadConversations,
  loadSettings,
  newId,
  saveActiveId,
  saveConversations,
  saveSettings,
  titleFrom,
} from './lib/storage'
import type { Conversation, Message, ModelInfo, Settings } from './lib/types'

const SUGGESTIONS = [
  { label: 'Explain a tricky bug', prompt: 'Explain why a React useEffect can run twice in development, and how to avoid duplicate fetches.' },
  { label: 'Write SQL', prompt: 'Write a SQL query that returns the top 5 customers by total invoice value this year.' },
  { label: 'Draft a message', prompt: 'Draft a short, friendly message to my team explaining that the release slipped by two days.' },
  { label: 'Plan my week', prompt: 'Help me plan a focused 5-day week with three priorities, deep-work blocks and a review on Friday.' },
]

interface InstallEvent extends Event {
  prompt: () => Promise<void>
}

/** Drops assistant turns from the end, so a retry re-runs from the user message. */
function trimTrailingAssistant(messages: Message[]): Message[] {
  let end = messages.length
  while (end > 0 && messages[end - 1].role === 'assistant') end--
  return messages.slice(0, end)
}

/**
 * Turns a bare/truncated upstream result into something the user can act on —
 * a reasoning-heavy model can consume the whole token budget before writing any
 * answer, which otherwise shows up as a silent empty bubble.
 */
function noticeFor(finishReason: string, content: string, reasoning: string): string | undefined {
  if (!content.trim()) {
    return reasoning.trim()
      ? 'The model spent its whole output budget on reasoning and produced no answer. Try again, or pick a faster model in Settings.'
      : 'The model returned an empty reply.'
  }
  if (finishReason === 'length') {
    return 'This reply hit the output length limit and was cut off — ask for the rest in a follow-up.'
  }
  return undefined
}

export default function App() {
  const [settings, setSettings] = useState<Settings>(() => loadSettings(''))
  const [conversations, setConversations] = useState<Conversation[]>(() => loadConversations())
  const [activeId, setActiveId] = useState<string | null>(() => loadActiveId())
  const [models, setModels] = useState<ModelInfo[]>([])
  const [serverError, setServerError] = useState<string | null>(null)
  const [loadingModels, setLoadingModels] = useState(true)
  const [live, setLive] = useState<{ text: string; reasoning: string } | null>(null)
  const [streaming, setStreaming] = useState(false)
  const [convoOpen, setConvoOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [installEvent, setInstallEvent] = useState<InstallEvent | null>(null)

  const abortRef = useRef<AbortController | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const stickRef = useRef(true)

  const active = useMemo(
    () => conversations.find((c) => c.id === activeId) ?? null,
    [conversations, activeId],
  )
  const activeModel = models.find((m) => m.id === settings.model)

  useEffect(() => {
    document.documentElement.classList.toggle('dark', settings.theme === 'dark')
  }, [settings.theme])

  useEffect(() => {
    const timer = setTimeout(() => saveConversations(conversations), 400)
    return () => clearTimeout(timer)
  }, [conversations])

  useEffect(() => {
    saveActiveId(activeId)
  }, [activeId])

  const loadModels = useCallback(async () => {
    setLoadingModels(true)
    try {
      const { models: found, defaultModel } = await fetchModels(settings.apiBase)
      setModels(found)
      setServerError(null)
      if (!settings.model && defaultModel) {
        setSettings((prev) => ({ ...prev, model: defaultModel }))
      }
    } catch (err) {
      setServerError((err as Error).message)
    } finally {
      setLoadingModels(false)
    }
  }, [settings.apiBase, settings.model])

  useEffect(() => {
    void loadModels()
    // Re-resolve models when the backend URL changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.apiBase])

  useEffect(() => {
    const handler = (event: Event) => {
      event.preventDefault()
      setInstallEvent(event as InstallEvent)
    }
    window.addEventListener('beforeinstallprompt', handler)
    return () => window.removeEventListener('beforeinstallprompt', handler)
  }, [])

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return
    if (!location.protocol.startsWith('http')) return
    navigator.serviceWorker.register('./sw.js').catch(() => {
      /* offline shell is a bonus, not a requirement */
    })
  }, [])

  const scrollToBottom = useCallback((smooth = false) => {
    const el = scrollRef.current
    if (!el) return
    el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' })
  }, [])

  useEffect(() => {
    if (stickRef.current) scrollToBottom()
  }, [active?.messages.length, live?.text, scrollToBottom])

  useEffect(() => {
    scrollToBottom()
  }, [activeId, scrollToBottom])

  const onScroll = () => {
    const el = scrollRef.current
    if (!el) return
    stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120
  }

  const commit = useCallback((convoId: string, message: Message) => {
    setConversations((prev) =>
      prev.map((c) =>
        c.id === convoId
          ? { ...c, messages: [...c.messages, message], updatedAt: message.createdAt }
          : c,
      ),
    )
  }, [])

  const runTurn = useCallback(
    async (convoId: string, text: string, mode: 'new' | 'retry') => {
      if (streaming) return
      setServerError(null)

      const now = Date.now()
      const existing = conversations.find((c) => c.id === convoId)
      const history = existing?.messages ?? []
      // A retry replaces the reply that failed, so drop trailing assistant turns.
      const base = mode === 'retry' ? trimTrailingAssistant(history) : history
      const turns = [...base.filter((m) => m.content).map((m) => ({ role: m.role, content: m.content }))]
      if (mode === 'new') turns.push({ role: 'user' as const, content: text })

      if (mode === 'new') {
        const userMessage: Message = { id: newId(), role: 'user', content: text, createdAt: now }
        setConversations((prev) => {
          const found = prev.find((c) => c.id === convoId)
          if (found) {
            return prev.map((c) =>
              c.id === convoId ? { ...c, messages: [...c.messages, userMessage], updatedAt: now } : c,
            )
          }
          const created: Conversation = {
            id: convoId,
            title: titleFrom(text),
            messages: [userMessage],
            createdAt: now,
            updatedAt: now,
          }
          return [created, ...prev]
        })
        if (!activeId) setActiveId(convoId)
      } else {
        setConversations((prev) =>
          prev.map((c) => (c.id === convoId ? { ...c, messages: trimTrailingAssistant(c.messages) } : c)),
        )
      }

      stickRef.current = true
      setStreaming(true)
      setLive({ text: '', reasoning: '' })

      const controller = new AbortController()
      abortRef.current = controller

      let acc = ''
      let reasoning = ''
      let finishReason = ''
      let frame = 0
      const flush = () => {
        frame = 0
        setLive({ text: acc, reasoning })
      }
      const schedule = () => {
        if (!frame) frame = requestAnimationFrame(flush)
      }

      try {
        await streamChat(
          settings.apiBase,
          { model: settings.model, system: settings.system },
          turns,
          {
            onDelta: (chunk) => {
              acc += chunk
              schedule()
            },
            onReasoning: (chunk) => {
              reasoning += chunk
              schedule()
            },
            onFinish: (reason) => {
              finishReason = reason
            },
          },
          controller.signal,
        )
        commit(convoId, {
          id: newId(),
          role: 'assistant',
          content: acc,
          reasoning: reasoning || undefined,
          createdAt: Date.now(),
          notice: noticeFor(finishReason, acc, reasoning),
        })
      } catch (err) {
        const error = err as Error
        const stopped = error.name === 'AbortError'
        if (stopped && !acc && !reasoning) {
          // Nothing was produced before the user hit Stop — leave no empty bubble.
        } else {
          commit(convoId, {
            id: newId(),
            role: 'assistant',
            content: acc,
            reasoning: reasoning || undefined,
            createdAt: Date.now(),
            notice: stopped ? undefined : noticeFor(finishReason, acc, reasoning),
            error: stopped ? undefined : error.message,
          })
          if (!stopped) setServerError(error.message)
        }
      } finally {
        if (frame) cancelAnimationFrame(frame)
        setLive(null)
        setStreaming(false)
        abortRef.current = null
      }
    },
    [activeId, commit, conversations, settings, streaming],
  )

  const send = useCallback(
    (text: string) => runTurn(activeId ?? newId(), text, 'new'),
    [activeId, runTurn],
  )

  const retry = useCallback(() => {
    if (!activeId) return
    const convo = conversations.find((c) => c.id === activeId)
    const lastUser = [...(convo?.messages ?? [])].reverse().find((m) => m.role === 'user')
    if (lastUser) void runTurn(activeId, lastUser.content, 'retry')
  }, [activeId, conversations, runTurn])

  const stop = () => abortRef.current?.abort()

  const startNewChat = () => {
    stop()
    setActiveId(null)
    setLive(null)
  }

  const deleteConversation = (id: string) => {
    setConversations((prev) => prev.filter((c) => c.id !== id))
    if (id === activeId) setActiveId(null)
  }

  const saveAll = (next: Settings) => {
    setSettings(next)
    saveSettings(next)
  }

  const install = async () => {
    if (!installEvent) return
    await installEvent.prompt()
    setInstallEvent(null)
  }

  const messages = active?.messages ?? []
  const showEmpty = messages.length === 0 && !live

  return (
    <div className="flex h-[100dvh] flex-col overflow-hidden bg-background text-foreground">
      <header className="flex shrink-0 items-center gap-1 border-b border-border/70 px-2 py-2">
        <button
          type="button"
          aria-label="Open chats"
          onClick={() => setConvoOpen(true)}
          className="flex size-9 items-center justify-center rounded-lg text-muted-foreground transition hover:bg-accent hover:text-foreground"
        >
          <PanelLeft className="size-5" />
        </button>

        <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setSettingsOpen(true)}>
          <div className="truncate text-[15px] font-semibold leading-tight">
            {active?.title ?? 'Shogo AI'}
          </div>
          <div className="flex items-center gap-1 truncate text-[11px] text-muted-foreground">
            {serverError ? (
              <>
                <span className="size-1.5 rounded-full bg-destructive" />
                Offline
              </>
            ) : loadingModels ? (
              <>
                <Loader2 className="size-2.5 animate-spin" /> Connecting…
              </>
            ) : (
              <>
                <span className="size-1.5 rounded-full bg-emerald-500" />
                {activeModel?.name ?? 'Shogo AI'}
              </>
            )}
          </div>
        </button>

        {installEvent ? (
          <button
            type="button"
            aria-label="Install app"
            onClick={install}
            className="flex size-9 items-center justify-center rounded-lg text-muted-foreground transition hover:bg-accent hover:text-foreground"
          >
            <Download className="size-4.5" />
          </button>
        ) : null}

        <button
          type="button"
          aria-label="New chat"
          onClick={startNewChat}
          className="flex size-9 items-center justify-center rounded-lg text-muted-foreground transition hover:bg-accent hover:text-foreground"
        >
          <Plus className="size-5" />
        </button>
        <button
          type="button"
          aria-label="Settings"
          onClick={() => setSettingsOpen(true)}
          className="flex size-9 items-center justify-center rounded-lg text-muted-foreground transition hover:bg-accent hover:text-foreground"
        >
          <Settings2 className="size-4.5" />
        </button>
      </header>

      <div ref={scrollRef} onScroll={onScroll} className="flex-1 overflow-y-auto overscroll-contain">
        {showEmpty ? (
          <div className="mx-auto flex max-w-lg flex-col items-center px-5 pt-10 pb-8 text-center">
            <div className="flex size-14 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-500 to-indigo-600 text-white shadow-lg shadow-indigo-500/20">
              <Sparkles className="size-7" />
            </div>
            <h1 className="mt-4 text-xl font-semibold">Shogo AI</h1>
            <p className="mt-1 max-w-xs text-[13.5px] leading-relaxed text-muted-foreground">
              Your assistant on this device. Ask anything — code, writing, planning, or a quick question.
            </p>

            {serverError ? (
              <div className="mt-5 w-full rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-left">
                <div className="text-[13px] font-medium text-destructive">Can’t reach the AI server</div>
                <div className="mt-0.5 break-words text-[12px] text-destructive/90">{serverError}</div>
                <button
                  type="button"
                  onClick={() => void loadModels()}
                  className="mt-2 flex items-center gap-1.5 rounded-lg bg-destructive/15 px-2.5 py-1.5 text-[12px] font-medium text-destructive"
                >
                  <RefreshCw className="size-3" /> Retry
                </button>
              </div>
            ) : null}

            <div className="mt-6 grid w-full grid-cols-1 gap-2 sm:grid-cols-2">
              {SUGGESTIONS.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => void send(item.prompt)}
                  disabled={streaming}
                  className="rounded-xl border border-border bg-card px-3 py-2.5 text-left text-[13px] transition active:scale-[0.99] hover:border-foreground/20 hover:bg-accent/50 disabled:opacity-50"
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="mx-auto max-w-2xl space-y-5 px-3.5 py-4">
            {messages.map((message, index) => (
              <MessageBubble
                key={message.id}
                message={message}
                onRetry={
                  index === messages.length - 1 && (message.error || message.notice) ? retry : undefined
                }
              />
            ))}
            {live ? (
              <MessageBubble
                streaming
                message={{ id: 'live', role: 'assistant', content: live.text, reasoning: live.reasoning || undefined, createdAt: Date.now() }}
              />
            ) : null}
            <div className="h-2" />
          </div>
        )}
      </div>

      <Composer streaming={streaming} disabled={Boolean(serverError) && !models.length} onSend={(t) => void send(t)} onStop={stop} />

      <ConversationsSheet
        open={convoOpen}
        onOpenChange={setConvoOpen}
        conversations={conversations}
        activeId={activeId}
        onSelect={setActiveId}
        onNew={startNewChat}
        onDelete={deleteConversation}
      />

      <SettingsSheet
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        settings={settings}
        models={models}
        onSave={saveAll}
      />
    </div>
  )
}
