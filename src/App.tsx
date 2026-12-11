import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUpRight, Download, Loader2, PanelLeft, Plus, RefreshCw, Settings2, Zap } from 'lucide-react'
import { AboutSheet } from './components/AboutSheet'
import { AlertsScreen } from './components/AlertsScreen'
import { AttachSheet } from './components/AttachSheet'
import { BottomNav, type Tab } from './components/BottomNav'
import { ChatsScreen } from './components/ChatsScreen'
import { Composer } from './components/Composer'
import { MessageBubble } from './components/MessageBubble'
import { MoreScreen } from './components/MoreScreen'
import { SettingsSheet } from './components/SettingsSheet'
import { fetchModels, probeConnection, streamChat, type ChatPart, type ChatTurn } from './lib/api'
import { canAccept, fileToAttachment } from './lib/files'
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
import type { Attachment, Conversation, Message, ModelInfo, Settings } from './lib/types'

const APP_VERSION = '1.2.0'
const MAX_ATTACHMENTS = 3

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
      ? 'The model spent its whole output budget on reasoning and produced no answer. Try again, or pick a faster model.'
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

/**
 * Builds the wire content for one turn. Photos are only re-sent for the message
 * being answered — replaying every image in the history would blow the request
 * size and the model's context for no benefit.
 */
function chatContent(
  text: string,
  attachments: Attachment[] | undefined,
  includeImages: boolean,
): string | ChatPart[] {
  if (!attachments?.length) return text

  const images: ChatPart[] = []
  const extra: string[] = []

  for (const file of attachments) {
    if (file.kind === 'image') {
      if (includeImages && file.data) {
        images.push({ type: 'image_url', image_url: { url: file.data } })
      } else {
        extra.push(`[photo attached: ${file.name}]`)
      }
    } else {
      extra.push(`--- ${file.name} ---\n${file.data}`)
    }
  }

  const body = [text.trim(), ...extra].filter(Boolean).join('\n\n').slice(0, 20000)
  if (!images.length) return body
  return [{ type: 'text', text: body || 'Describe this.' }, ...images]
}

function buildTurns(messages: Message[], imagesOnLastUser: boolean): ChatTurn[] {
  const kept = messages.filter((m) => m.content.trim() || m.attachments?.length)
  const lastUser = kept.map((m) => m.role).lastIndexOf('user')
  return kept.map((message, index) => ({
    role: message.role,
    content: chatContent(message.content, message.attachments, imagesOnLastUser && index === lastUser),
  }))
}

export default function App() {
  const [settings, setSettings] = useState<Settings>(() => loadSettings('auto'))
  const [conversations, setConversations] = useState<Conversation[]>(() => loadConversations())
  const [activeId, setActiveId] = useState<string | null>(() => loadActiveId())
  const [models, setModels] = useState<ModelInfo[]>([])
  const [serverError, setServerError] = useState<string | null>(null)
  const [loadingModels, setLoadingModels] = useState(true)
  const [warming, setWarming] = useState(false)
  const [live, setLive] = useState<{ text: string; reasoning: string } | null>(null)
  const [streaming, setStreaming] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [attachOpen, setAttachOpen] = useState(false)
  const [aboutOpen, setAboutOpen] = useState(false)
  const [installEvent, setInstallEvent] = useState<InstallEvent | null>(null)
  const [tab, setTab] = useState<Tab>('home')
  const [pending, setPending] = useState<Attachment[]>([])
  const [attachError, setAttachError] = useState<string | null>(null)

  const abortRef = useRef<AbortController | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const stickRef = useRef(true)
  const aliveRef = useRef(true)
  const fileRef = useRef<HTMLInputElement>(null)
  const cameraRef = useRef<HTMLInputElement>(null)
  const photoRef = useRef<HTMLInputElement>(null)

  const active = useMemo(
    () => conversations.find((c) => c.id === activeId) ?? null,
    [conversations, activeId],
  )
  const activeModel = models.find((m) => m.id === settings.model)
  const modelName = settings.model === 'auto' ? 'Auto' : (activeModel?.name ?? 'Auto')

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
    // Direct mode does not use the server's model list at all — probing it
    // would only paint a red status for a server that is no longer in the path.
    if (settings.directKey?.trim()) {
      setModels([])
      setServerError(null)
      setWarming(false)
      setLoadingModels(false)
      return
    }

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
        const { models: found } = await fetchModels(settings.apiBase)
        if (!aliveRef.current) return
        setModels(found)
        setServerError(null)
        setWarming(false)
        setLoadingModels(false)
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
    // Inside the APK the assets are already local, and a cache layer on top of a
    // same-origin API is one more thing that can serve a stale or blocked reply.
    if (navigator.userAgent.indexOf('ShogoAI/') !== -1) return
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
    async (convoId: string, text: string, mode: 'new' | 'retry', attachments: Attachment[] = []) => {
      if (streaming) return
      setServerError(null)

      const now = Date.now()
      const existing = conversations.find((c) => c.id === convoId)
      const history = existing?.messages ?? []
      const base = mode === 'retry' ? trimTrailingAssistant(history) : history
      const turns = buildTurns(base, mode === 'retry')

      if (mode === 'new') {
        const userMessage: Message = {
          id: newId(),
          role: 'user',
          content: text,
          createdAt: now,
          attachments: attachments.length ? attachments : undefined,
        }
        turns.push({ role: 'user', content: chatContent(text, attachments, true) })
        setConversations((prev) => {
          const found = prev.find((c) => c.id === convoId)
          if (found) {
            return prev.map((c) =>
              c.id === convoId ? { ...c, messages: [...c.messages, userMessage], updatedAt: now } : c,
            )
          }
          const created: Conversation = {
            id: convoId,
            title: titleFrom(text || attachments[0]?.name || 'Attachment'),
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
          settings,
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
            onReset: () => {
              acc = ''
              reasoning = ''
              finishReason = ''
              setLive({ text: '', reasoning: '' })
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
          const networkish = isNetworkError(error.message)
          // Ask the server what it can actually receive. A GET that works while
          // a POST fails is the proxy refusing the request — worth saying out
          // loud instead of leaving a bare status code to puzzle over.
          let detail = error.message
          if (!settings.directKey?.trim()) {
            const probe = await probeConnection(settings.apiBase).catch(() => '')
            if (probe) detail = `${detail}\n\nReachability: ${probe}`
          }
          commit(convoId, {
            id: newId(),
            role: 'assistant',
            content: acc,
            reasoning: reasoning || undefined,
            createdAt: Date.now(),
            // An error is the whole story — an amber notice beside it just says
            // the same thing twice.
            error: networkish
              ? `Couldn’t reach the server — the request never completed. Check your connection, then try again.\n\nReachability: ${detail}`
              : detail,
          })
          if (networkish) {
            setServerError(`${error.message} · ${settings.apiBase || location.origin}`)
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
    (text: string) => {
      if (streaming) return
      const attachments = pending
      setPending([])
      setAttachError(null)
      stickRef.current = true
      setTab('home')
      void runTurn(activeId ?? newId(), text, 'new', attachments)
    },
    [activeId, pending, runTurn, streaming],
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
    setPending([])
    setTab('home')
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

  const handleFiles = async (list: FileList | null) => {
    if (!list?.length) return
    setAttachError(null)

    const room = MAX_ATTACHMENTS - pending.length
    if (room <= 0) {
      setAttachError(`You can attach up to ${MAX_ATTACHMENTS} files per message.`)
      return
    }

    try {
      const added = await Promise.all(
        Array.from(list)
          .slice(0, room)
          .map((file) => fileToAttachment(file)),
      )
      setPending((prev) => [...prev, ...added].slice(0, MAX_ATTACHMENTS))
    } catch (err) {
      setAttachError((err as Error).message)
    }
  }

  const onPick = (ref: React.RefObject<HTMLInputElement | null>) => {
    const input = ref.current
    if (!input) return
    if (!canAccept(pending.length)) {
      setAttachError(`You can attach up to ${MAX_ATTACHMENTS} files per message.`)
      return
    }
    input.value = ''
    input.click()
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
        : { dot: 'bg-emerald-500', text: modelName }

  const header = (
    <header className="flex shrink-0 items-center gap-1 border-b border-white/[0.06] bg-background/85 px-2 py-2 backdrop-blur-xl">
      <button
        type="button"
        aria-label="Open chats"
        onClick={() => setTab('chats')}
        className="flex size-9 items-center justify-center rounded-xl text-muted-foreground transition hover:bg-white/[0.06] hover:text-foreground active:scale-95"
      >
        <PanelLeft className="size-[19px]" />
      </button>

      <button
        type="button"
        onClick={() => setAttachOpen(true)}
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
  )

  return (
    <div className="flex h-[100dvh] flex-col overflow-hidden bg-background text-foreground">
      {tab === 'home' ? header : null}

      {tab === 'home' && serverError && models.length ? (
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

      <div className="flex min-h-0 flex-1 flex-col">
        {tab === 'chats' ? (
          <div className="flex-1 overflow-y-auto">
            <ChatsScreen
              conversations={conversations}
              activeId={activeId}
              onSelect={(id) => {
                setActiveId(id)
                setTab('home')
              }}
              onNew={startNewChat}
              onDelete={deleteConversation}
            />
          </div>
        ) : tab === 'alerts' ? (
          <div className="flex-1 overflow-y-auto">
            <AlertsScreen modelName={modelName} />
          </div>
        ) : tab === 'more' ? (
          <div className="flex-1 overflow-y-auto">
            <MoreScreen
              modelName={modelName}
              version={APP_VERSION}
              onOpenChats={() => setTab('chats')}
              onOpenModels={() => setAttachOpen(true)}
              onOpenSettings={() => setSettingsOpen(true)}
              onOpenAbout={() => setAboutOpen(true)}
            />
          </div>
        ) : (
          <>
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
                    Ask anything — code, writing, planning, or attach a photo.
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
                        index === messages.length - 1 && (message.error || message.notice)
                          ? retry
                          : undefined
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

            {attachError ? (
              <div className="mx-3 mb-1 flex items-start gap-2 rounded-xl border border-amber-500/25 bg-amber-500/[0.08] px-3 py-2">
                <p className="min-w-0 flex-1 text-[11.5px] leading-snug break-words text-amber-400">
                  {attachError}
                </p>
                <button
                  type="button"
                  onClick={() => setAttachError(null)}
                  className="shrink-0 text-[11px] font-medium text-amber-400/80"
                >
                  Dismiss
                </button>
              </div>
            ) : null}

            <Composer
              streaming={streaming}
              disabled={unreachable}
              modelName={modelName}
              attachments={pending}
              onOpenAttach={() => setAttachOpen(true)}
              onRemoveAttachment={(id) => setPending((prev) => prev.filter((a) => a.id !== id))}
              onSend={send}
              onStop={stop}
            />
          </>
        )}
      </div>

      <BottomNav tab={tab} unread={0} onChange={setTab} />

      <AttachSheet
        open={attachOpen}
        onOpenChange={setAttachOpen}
        models={models}
        selected={settings.model}
        onSelectModel={(id) => saveAll({ ...settings, model: id })}
        onBrowseFiles={() => onPick(fileRef)}
        onCamera={() => onPick(cameraRef)}
        onPhotoLibrary={() => onPick(photoRef)}
      />


      <SettingsSheet
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        settings={settings}
        models={models}
        onSave={saveAll}
      />

      <AboutSheet
        open={aboutOpen}
        onOpenChange={setAboutOpen}
        version={APP_VERSION}
        modelName={modelName}
        apiBase={settings.apiBase}
      />

      <input
        ref={fileRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => void handleFiles(e.target.files)}
      />
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => void handleFiles(e.target.files)}
      />
      <input
        ref={photoRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => void handleFiles(e.target.files)}
      />
    </div>
  )
}
