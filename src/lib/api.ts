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
  settings: Settings,
  turns: ChatTurn[],
  handlers: StreamHandlers,
  signal?: AbortSignal,
): Promise<void> {
  // Direct mode: with a provider key the phone talks to the provider itself, so
  // nothing between it and the reply can fail — no proxy, no pod cold start.
  if (settings.directKey?.trim()) {
    try {
      await directStream(settings, turns, handlers, signal)
      return
    } catch (err) {
      if (signal?.aborted || !worthFallback(err)) throw err
    }
    handlers.onReset?.()
    await directOnce(settings, turns, handlers, signal)
    return
  }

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

/** Any OpenAI-compatible provider the user already has a key for. */
export const DIRECT_DEFAULT_BASE = 'https://api.openai.com/v1'
export const DIRECT_DEFAULT_MODEL = 'gpt-4o-mini'

function directUrl(settings: Settings): string {
  const base = (settings.directBase?.trim() || DIRECT_DEFAULT_BASE).replace(/\/+$/, '')
  return `${base}/chat/completions`
}

function directBody(settings: Settings, turns: ChatTurn[], stream: boolean): string {
  const system = settings.system?.trim()
  return JSON.stringify({
    model: settings.directModel?.trim() || DIRECT_DEFAULT_MODEL,
    stream,
    messages: system ? [{ role: 'system', content: system }, ...turns] : turns,
  })
}

function directHeaders(settings: Settings): Record<string, string> {
  return {
    'content-type': 'application/json',
    authorization: `Bearer ${(settings.directKey ?? '').trim()}`,
  }
}

type ProviderChunk = {
  error?: { message?: string } | string
  choices?: Array<{
    finish_reason?: string
    delta?: { content?: string; reasoning?: string; reasoning_content?: string }
    message?: { content?: string; reasoning?: string }
  }>
}

async function directStream(
  settings: Settings,
  turns: ChatTurn[],
  handlers: StreamHandlers,
  signal?: AbortSignal,
): Promise<void> {
  const res = await fetch(directUrl(settings), {
    method: 'POST',
    headers: directHeaders(settings),
    body: directBody(settings, turns, true),
    signal,
  })
  if (!res.ok) throw new ChatError(await readError(res), res.status)
  if (!res.body) throw new ChatError('The provider returned an empty response')

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let finish = ''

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
      if (!data || data === '[DONE]') continue
      let chunk: ProviderChunk
      try {
        chunk = JSON.parse(data) as ProviderChunk
      } catch {
        continue
      }
      if (chunk.error) {
        const message =
          typeof chunk.error === 'string' ? chunk.error : (chunk.error.message ?? 'Provider error')
        throw new ChatError(message)
      }
      const choice = chunk.choices?.[0]
      const reasoning = choice?.delta?.reasoning ?? choice?.delta?.reasoning_content
      if (reasoning) handlers.onReasoning?.(reasoning)
      if (choice?.delta?.content) handlers.onDelta(choice.delta.content)
      if (choice?.finish_reason) finish = choice.finish_reason
    }
  }
  if (finish) handlers.onFinish?.(finish)
  handlers.onDone?.()
}

async function directOnce(
  settings: Settings,
  turns: ChatTurn[],
  handlers: StreamHandlers,
  signal?: AbortSignal,
): Promise<void> {
  const res = await fetch(directUrl(settings), {
    method: 'POST',
    headers: directHeaders(settings),
    body: directBody(settings, turns, false),
    signal,
  })
  if (!res.ok) throw new ChatError(await readError(res), res.status)

  const body = (await res.json()) as ProviderChunk
  if (body.error) {
    const message = typeof body.error === 'string' ? body.error : (body.error.message ?? 'Provider error')
    throw new ChatError(message)
  }
  const choice = body.choices?.[0]
  if (choice?.message?.reasoning) handlers.onReasoning?.(choice.message.reasoning)
  if (choice?.message?.content) handlers.onDelta(choice.message.content)
  if (choice?.finish_reason) handlers.onFinish?.(choice.finish_reason)
  handlers.onDone?.()
}

/**
 * Asks the server what it can actually receive. A GET that succeeds while a
 * POST fails is a proxy refusing the method — a different problem (and a
 * different fix) from a server that rejects the request or an upstream that is
 * down, and the app can now say which one it hit.
 */
export async function probeConnection(apiBase: string): Promise<string> {
  const run = async (method: 'GET' | 'POST'): Promise<string> => {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 10000)
    try {
      const res = await fetch(endpoint(apiBase, '/api/_probe'), {
        method,
        ...(method === 'POST'
          ? { headers: { 'content-type': 'application/json' }, body: '{"ping":1}' }
          : {}),
        signal: controller.signal,
      })
      const text = (await res.text().catch(() => ''))
        .replace(/<[^>]*>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 60)
      return `${method} ${res.status}${res.ok ? '' : ` “${text}”`}`
    } catch {
      return `${method} no response`
    } finally {
      clearTimeout(timer)
    }
  }

  const [get, post] = await Promise.all([run('GET'), run('POST')])
  return `${get} · ${post}`
}
