import type { Conversation, Settings } from './types'

const CONVOS_KEY = 'shogo.conversations.v1'
const ACTIVE_KEY = 'shogo.activeConversation.v1'
const SETTINGS_KEY = 'shogo.settings.v1'

export const DEFAULT_SYSTEM =
  'You are Shogo AI, a helpful, capable assistant. Answer clearly and concisely, using markdown for structure and fenced code blocks for code. If you are unsure about something, say so plainly instead of guessing.'

/**
 * When the app is served by the pod, requests can be relative ('/api/chat').
 * The Android APK loads the UI from bundled assets, so it is handed an
 * absolute backend URL through `config.js` at packaging time.
 */
export function defaultApiBase(): string {
  if (typeof window === 'undefined') return ''
  const injected = window.__SHOGO_API_BASE__
  if (typeof injected === 'string' && injected.trim()) return injected.trim().replace(/\/$/, '')
  return ''
}

export function loadSettings(defaultModel: string): Settings {
  const fallback: Settings = {
    model: defaultModel,
    system: DEFAULT_SYSTEM,
    theme: 'dark',
    apiBase: defaultApiBase(),
  }
  try {
    const raw = localStorage.getItem(SETTINGS_KEY)
    if (!raw) return fallback
    const parsed = JSON.parse(raw) as Partial<Settings>
    return {
      model: parsed.model || fallback.model,
      system: typeof parsed.system === 'string' ? parsed.system : fallback.system,
      theme: parsed.theme === 'light' ? 'light' : 'dark',
      apiBase: typeof parsed.apiBase === 'string' ? parsed.apiBase : fallback.apiBase,
      directKey: typeof parsed.directKey === 'string' ? parsed.directKey : '',
      directBase: typeof parsed.directBase === 'string' ? parsed.directBase : '',
      directModel: typeof parsed.directModel === 'string' ? parsed.directModel : '',
    }
  } catch {
    return fallback
  }
}

export function saveSettings(settings: Settings) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings))
  } catch {
    /* storage full or blocked — settings stay in memory for this session */
  }
}

export function loadConversations(): Conversation[] {
  try {
    const raw = localStorage.getItem(CONVOS_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as Conversation[]
    if (!Array.isArray(parsed)) return []
    return parsed.filter((c) => c && typeof c.id === 'string' && Array.isArray(c.messages))
  } catch {
    return []
  }
}

/** Photos are the only large thing we persist, so they are what gets shed. */
function evictImages(conversations: Conversation[], keepRecent: number): Conversation[] {
  const keep = new Set(
    [...conversations]
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, keepRecent)
      .map((c) => c.id),
  )
  return conversations.map((convo) =>
    keep.has(convo.id)
      ? convo
      : {
          ...convo,
          messages: convo.messages.map((message) =>
            message.attachments?.length
              ? {
                  ...message,
                  attachments: message.attachments.map((file) =>
                    file.kind === 'image' ? { ...file, data: '' } : file,
                  ),
                }
              : message,
          ),
        },
  )
}

export function saveConversations(conversations: Conversation[]) {
  const trimmed = conversations.slice(0, 60)
  try {
    localStorage.setItem(CONVOS_KEY, JSON.stringify(trimmed))
    return
  } catch {
    /* quota exceeded — fall through and shed photo data */
  }
  // Keep the text of every chat; drop only older image payloads, newest first.
  try {
    localStorage.setItem(CONVOS_KEY, JSON.stringify(evictImages(trimmed, 3)))
    return
  } catch {
    /* still too large */
  }
  try {
    localStorage.setItem(CONVOS_KEY, JSON.stringify(evictImages(trimmed, 0)))
  } catch {
    /* nothing more to give up — history stays in memory for this session */
  }
}

export function loadActiveId(): string | null {
  try {
    return localStorage.getItem(ACTIVE_KEY)
  } catch {
    return null
  }
}

export function saveActiveId(id: string | null) {
  try {
    if (id) localStorage.setItem(ACTIVE_KEY, id)
    else localStorage.removeItem(ACTIVE_KEY)
  } catch {
    /* ignore */
  }
}

export function newId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

export function titleFrom(text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (!clean) return 'New chat'
  return clean.length > 48 ? `${clean.slice(0, 48)}…` : clean
}
