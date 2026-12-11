import type { ModelInfo, Settings } from './types'

export type ChatPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } }

export interface ChatTurn {
  role: 'user' | 'assistant'
  content: string | ChatPart[]
}

function endpoint(apiBase: string, path: string): string {
  return `${apiBase.replace(/\/$/, '')}${path}`
}

async function readError(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { error?: string }
    if (body?.error) return body.error
  } catch {
    /* fall through to the status line */
  }
  return `Request failed (HTTP ${res.status})`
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
    throw new Error(
      controller.signal.aborted ? 'The server did not respond in time' : (err as Error).message,
    )
  } finally {
    clearTimeout(timer)
  }
  if (!res.ok) throw new Error(await readError(res))
  const body = (await res.json()) as { models?: ModelInfo[]; defaultModel?: string }
  return { models: body.models ?? [], defaultModel: body.defaultModel }
}

export interface StreamHandlers {
  onDelta: (text: string) => void
  onReasoning?: (text: string) => void
  /** Called once with the upstream finish reason, e.g. 'stop' or 'length'. */
  onFinish?: (reason: string) => void
  onDone?: () => void
}

/**
 * Streams a reply from the pod's /api/chat endpoint. Our server normalizes the
 * upstream provider format into `{ type: 'delta' | 'reasoning', text }` events,
 * terminated by a `[DONE]` sentinel.
 */
export async function streamChat(
  apiBase: string,
  settings: Pick<Settings, 'model' | 'system'>,
  turns: ChatTurn[],
  handlers: StreamHandlers,
  signal?: AbortSignal,
): Promise<void> {
  const res = await fetch(endpoint(apiBase, '/api/chat'), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ messages: turns, model: settings.model, system: settings.system }),
    signal,
  })

  if (!res.ok) throw new Error(await readError(res))
  if (!res.body) throw new Error('The server returned an empty response')

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  while (true) {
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
