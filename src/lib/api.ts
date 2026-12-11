import type { ModelInfo, Settings } from './types'

export type ChatPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } }

export interface ChatTurn {
  role: 'user' | 'assistant'
  content: string | ChatPart[]
}

/** Carries the HTTP status so callers can distinguish a gateway blip from a bad request. */
export class ChatError extends Error {
  readonly status: number

  constructor(message: string, status = 0) {
    super(message)
    this.name = 'ChatError'
    this.status = status
  }
}

function endpoint(apiBase: string, path: string): string {
  return `${apiBase.replace(/\/$/, '')}${path}`
}

/**
 * Reads the server's error text. The body is often plain text or an HTML page
 * from an edge proxy rather than our JSON, so keep a readable snippet — a bare
 * status code leaves the user (and us) with nothing to act on.
 */
async function readError(res: Response): Promise<string> {
  const text = await res.text().catch(() => '')
  try {
    const body = JSON.parse(text) as { error?: string }
    if (body?.error) return body.error
  } catch {
    /* not our JSON */
  }
  const snippet = text
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 140)
  return snippet ? `HTTP ${res.status}: ${snippet}` : `Request failed (HTTP ${res.status})`
}

export async function fetchModels(apiBase: string): Promise<{ models: ModelInfo[]; defaultModel?: string }> {
  // A sleeping pod can accept the TCP connection but never answer, so a bare
  // fetch would hang past the app's whole wake-retry budget.
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 20000)
  let res: Response
  try {
    res = await fetch(endpoint(apiBase, '/api/models'), { signal: controller.signal })
  } catch (err) {
    throw new ChatError(
      controller.signal.aborted ? 'The server did not respond in time' : (err as Error).message,
    )
  } finally {
    clearTimeout(timer)
  }
  if (!res.ok) throw new ChatError(await readError(res), res.status)
  const body = (await res.json()) as { models?: ModelInfo[]; defaultModel?: string }
  return { models: body.models ?? [], defaultModel: body.defaultModel }
}

export interface StreamHandlers {
  onDelta: (text: string) => void
  onReasoning?: (text: string) => void
  /** Called once with the upstream finish reason, e.g. 'stop' or 'length'. */
  onFinish?: (reason: string) => void
  onDone?: () => void
  /** Clear anything already rendered before a fallback re-sends the turn. */
  onReset?: () => void
}

function requestBody(
  settings: Pick<Settings, 'model' | 'system'>,
  turns: ChatTurn[],
  stream: boolean,
): string {
  return JSON.stringify({
    messages: turns,
    model: settings.model,
    system: settings.system,
    ...(stream ? {} : { stream: false }),
  })
}

/** True when the failure is worth retrying down a different transport. */
function worthFallback(err: unknown): boolean {
  if (err instanceof ChatError) return err.status >= 500
  const message = (err as Error)?.message ?? ''
  return /failed to fetch|networkerror|load failed|fetch failed|econnrefused|timed? ?out|network connection/i.test(
    message,
  )
}

async function streamOnce(
  apiBase: string,
  settings: Pick<Settings, 'model' | 'system'>,
  turns: ChatTurn[],
  handlers: StreamHandlers,
  signal?: AbortSignal,
): Promise<void> {
  const res = await fetch(endpoint(apiBase, '/api/chat'), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: requestBody(settings, turns, true),
    signal,
  })

  if (!res.ok) throw new ChatError(await readError(res), res.status)
  if (!res.body) throw new ChatError('The server returned an empty response')

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })

    const frames = buffer.split('\n\n')
    buffer = frames.pop() ?? ''

    for (const frame of frames) {
      const line = frame.split('\n').find((l) => l.startsWith('data:'))
      if (!line) continue
      const data = line.slice(5).trim()
      if (!data) continue
      if (data === '[DONE]') {
        handlers.onDone?.()
        return
      }
      try {
        const event = JSON.parse(data) as { type?: string; text?: string; reason?: string }
        if (event.type === 'delta' && event.text) handlers.onDelta(event.text)
        else if (event.type === 'reasoning' && event.text) handlers.onReasoning?.(event.text)
        else if (event.type === 'finish' && event.reason) handlers.onFinish?.(event.reason)
      } catch {
        /* ignore an incomplete JSON fragment */
      }
    }
  }
  handlers.onDone?.()
}

/**
 * Streaming is one request/response exchange kept open for the length of the
 * reply, and some mobile networks and proxies break that long-lived response
 * (the client sees a gateway error instead of an answer). When that happens we
 * re-send the same turn with `stream: false` — one ordinary JSON body — and
 * render the finished text in a single pass.
 */
export async function streamChat(
  apiBase: string,
  settings: Pick<Settings, 'model' | 'system'>,
  turns: ChatTurn[],
  handlers: StreamHandlers,
  signal?: AbortSignal,
): Promise<void> {
  try {
    await streamOnce(apiBase, settings, turns, handlers, signal)
    return
  } catch (err) {
    if (signal?.aborted || !worthFallback(err)) throw err
  }

  handlers.onReset?.()

  const res = await fetch(endpoint(apiBase, '/api/chat'), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: requestBody(settings, turns, false),
    signal,
  })

  if (!res.ok) throw new ChatError(await readError(res), res.status)

  const body = (await res.json()) as {
    content?: string
    reasoning?: string
    finishReason?: string
    error?: string
  }
  if (body.error) throw new ChatError(body.error)

  if (body.reasoning) handlers.onReasoning?.(body.reasoning)
  if (body.content) handlers.onDelta(body.content)
  if (body.finishReason) handlers.onFinish?.(body.finishReason)
  handlers.onDone?.()
}
