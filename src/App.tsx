import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUpRight, Download, Loader2, PanelLeft, Plus, RefreshCw, Settings2, Zap } from 'lucide-react'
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

/** The pod sleeps when idle, so a cold start is normal — retry before giving up. */
const WAKE_DELAYS = [0, 2000, 4000, 8000, 12000]

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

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

/** Distinguishes "the server is unreachable" from "the model returned an error". */
function isNetworkError(message: string): boolean {
  return /failed to fetch|networkerror|load failed|fetch failed|econnrefused|timed? ?out/i.test(message)
}

export default function App() {
  const [settings, setSettings] = useState<Settings>(() => loadSettings(''))
  const [conversations, setConversations] = useState<Conversation[]>(() => loadConversations())
  const [activeId, setActiveId] = useState<string | null>(() => loadActiveId())
  const [models, setModels] = useState<ModelInfo[]>([])
  const [serverError, setServerError] = useState<string | null>(null)
  const [loadingModels, setLoadingModels] = useState(true)
  const [warming, setWarming] = useState(false)
  const [live, setLive] = useState<{ text: string; reasoning: string } | null>(null)
  const [streaming, setStreaming] = useState(false)
  const [convoOpen, setConvoOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [installEvent, setInstallEvent] = useState<InstallEvent | null>(null)

  const abortRef = useRef<AbortController | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const stickRef = useRef(true)
  const aliveRef = useRef(true)

  const active = useMemo(
    () => conversations.find((c) => c.id === activeId) ?? null,
    [conversations, activeId],
  )
  const activeModel = models.find((m) => m.id === settings.model)

  useEffect(() => {
    aliveRef.current = true
    return () => {
      aliveRef.current = false
    }
  }, [])

  useEffect(() => {
    const timer = setTimeout(() => saveConversations(conversations), 400)
    return () => clearTimeout(timer)
  }, [conversations])

  useEffect(() => {
    saveActiveId(activeId)
  }, [activeId])

  const loadModels = useCallback(async () => {
    setLoadingModels(true)
    setWarming(false)
    let lastError = 'Could not reach the server'

    for (let attempt = 0; attempt < WAKE_DELAYS.length; attempt++) {
      if (WAKE_DELAYS[attempt]) {
        if (attempt > 0) setWarming(true)
        await sleep(WAKE_DELAYS[attempt])
      }
      if (!aliveRef.current) return

      try {
        const { models: found, defaultModel } = await fetchModels(settings.apiBase)
        if (!aliveRef.current) return
        setModels(found)
        setServerError(null)
        setWarming(false)
        setLoadingModels(false)
        if (defaultModel) {
          setSettings((prev) => (prev.model ? prev : { ...prev, model: defaultModel }))
        }
        return
      } catch (err) {
        lastError = (err as Error).message
      }
    }

    if (!aliveRef.current) return
    setWarming(false)
    setLoadingModels(false)
    setServerError(lastError)
  }, [settings.apiBase])

  useEffect(() => {
    void loadModels()
  }, [loadModels])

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
        const stopped = controller.signal.aborted
        if (!stopped) {
          commit(convoId, {
            id: newId(),
            role: 'assistant',
            content: acc,
            reasoning: reasoning || undefined,
            createdAt: Date.now(),
            notice: stopped ? undefined : noticeFor(finishReason, acc, reasoning),
            error: stopped ? undefined : error.message,
          })
          if (isNetworkError(error.message)) {
            setServerError(error.message)
            // The reply never started: a sleeping pod is the likely cause.
            void loadModels()
          }
        }
      } finally {
        if (frame) cancelAnimationFrame(frame)
        setLive(null)
        setStreaming(false)
        abortRef.current = null
      }
    },
    [activeId, commit, conversations, settings, streaming, loadModels],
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
  const unreachable = Boolean(serverError) && !models.length

  const status = serverError
    ? { dot: 'bg-destructive', text: warming ? 'Waking server…' : 'No connection' }
    : warming
      ? { dot: 'bg-amber-400 animate-pulse', text: 'Waking server…' }
      : loadingModels
        ? { dot: 'bg-muted-foreground animate-pulse', text: 'Connecting…' }
        : { dot: 'bg-emerald-500', text: activeModel?.name ?? 'Shogo' }

  return (
    <div className="flex h-[100dvh] flex-col overflow-hidden bg-background text-foreground">
      <header className="flex shrink-0 items-center gap-1 border-b border-white/[0.06] bg-background/85 px-2 py-2 backdrop-blur-xl">
        <button
          type="button"
          aria-label="Open chats"
          onClick={() => setConvoOpen(true)}
          className="flex size-9 items-center justify-center rounded-xl text-muted-foreground transition hover:bg-white/[0.06] hover:text-foreground active:scale-95"
        >
          <PanelLeft className="size-[19px]" />
        </button>

        <button
          type="button"
          onClick={() => setSettingsOpen(true)}
          className="min-w-0 flex-1 px-1 text-left"
        >
          <div className="truncate text-[14.5px] font-semibold leading-tight tracking-[-0.01em]">
            {active?.title ?? 'Shogo'}
          </div>
          <div className="mt-0.5 flex items-center gap-1.5 text-[11px] leading-none text-muted-foreground">
            <span className={`size-1.5 shrink-0 rounded-full ${status.dot}`} />
            <span className="truncate">{status.text}</span>
          </div>
        </button>

        {installEvent ? (
          <button
            type="button"
            aria-label="Install app"
            onClick={install}
            className="flex size-9 items-center justify-center rounded-xl text-muted-foreground transition hover:bg-white/[0.06] hover:text-foreground active:scale-95"
          >
            <Download className="size-[18px]" />
          </button>
        ) : null}

        <button
          type="button"
          aria-label="New chat"
          onClick={startNewChat}
          className="flex size-9 items-center justify-center rounded-xl text-muted-foreground transition hover:bg-white/[0.06] hover:text-foreground active:scale-95"
        >
          <Plus className="size-5" />
        </button>
      </header>

      {serverError && models.length ? (
        <div className="flex shrink-0 items-center gap-2 border-b border-destructive/20 bg-destructive/[0.07] px-3 py-1.5">
          <span className="size-1.5 shrink-0 rounded-full bg-destructive" />
          <p className="min-w-0 flex-1 truncate text-[11.5px] text-destructive">{serverError}</p>
          <button
            type="button"
            onClick={() => void loadModels()}
            className="flex min-h-7 shrink-0 items-center gap-1 rounded-full bg-destructive/15 px-2 text-[11.5px] font-medium text-destructive active:scale-95"
          >
            <RefreshCw className="size-3" /> Retry
          </button>
        </div>
      ) : null}

      <div ref={scrollRef} onScroll={onScroll} className="flex-1 overflow-y-auto overscroll-contain">
        {showEmpty ? (
          <div className="mx-auto flex min-h-full max-w-lg flex-col items-center justify-center px-5 py-8">
            <div className="relative">
              <div className="brand-gradient animate-orb absolute inset-0 -z-10 rounded-full opacity-60 blur-2xl" />
              <div className="brand-gradient flex size-16 items-center justify-center rounded-[22px] shadow-[0_12px_40px_-12px_rgba(124,92,255,0.9)]">
                <Zap className="size-8 text-white" fill="currentColor" strokeWidth={0} />
              </div>
            </div>

            <h1 className="mt-5 text-[23px] font-semibold tracking-[-0.02em]">Shogo</h1>
            <p className="mt-1.5 max-w-[17rem] text-center text-[13.5px] leading-relaxed text-muted-foreground">
              Ask anything — code, writing, planning, or a quick question.
            </p>

            {unreachable ? (
              <div className="mt-6 w-full rounded-2xl border border-destructive/25 bg-destructive/[0.07] p-3.5 text-left">
                <div className="text-[13.5px] font-semibold text-destructive">
                  {warming ? 'Waking the server…' : 'Can’t reach the server'}
                </div>
                <p className="mt-1 text-[12px] leading-relaxed break-words text-destructive/80">
                  {serverError}
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void loadModels()}
                    className="flex min-h-8 items-center gap-1.5 rounded-lg bg-destructive/15 px-2.5 text-[12px] font-medium text-destructive active:scale-95"
                  >
                    {warming ? (
                      <Loader2 className="size-3 animate-spin" />
                    ) : (
                      <RefreshCw className="size-3" />
                    )}
                    Retry
                  </button>
                  <button
                    type="button"
                    onClick={() => setSettingsOpen(true)}
                    className="flex min-h-8 items-center gap-1.5 rounded-lg bg-white/[0.06] px-2.5 text-[12px] font-medium text-foreground active:scale-95"
                  >
                    <Settings2 className="size-3" /> Server settings
                  </button>
                </div>
              </div>
            ) : (
              <div className="mt-7 grid w-full grid-cols-1 gap-2 sm:grid-cols-2">
                {SUGGESTIONS.map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => void send(item.prompt)}
                    disabled={streaming || loadingModels}
                    className="flex items-center justify-between gap-3 rounded-2xl border border-white/[0.07] bg-[var(--surface-1)] px-3.5 py-3 text-left text-[13px] text-foreground/90 transition hover:border-white/[0.14] hover:bg-white/[0.04] active:scale-[0.99] disabled:opacity-50"
                  >
                    <span className="min-w-0">{item.label}</span>
                    <ArrowUpRight className="size-4 shrink-0 text-foreground/45" />
                  </button>
                ))}
              </div>
            )}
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
                message={{
                  id: 'live',
                  role: 'assistant',
                  content: live.text,
                  reasoning: live.reasoning || undefined,
                  createdAt: Date.now(),
                }}
              />
            ) : null}
            <div className="h-2" />
          </div>
        )}
      </div>

      <Composer
        streaming={streaming}
        disabled={unreachable}
        modelName={activeModel?.name}
        onOpenSettings={() => setSettingsOpen(true)}
        onSend={(t) => void send(t)}
        onStop={stop}
      />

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
