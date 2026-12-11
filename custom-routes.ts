// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 Shogo Technologies, Inc.
/**
 * Custom API Routes — Shogo AI chat backend.
 *
 * The pod carries an OpenAI-compatible AI gateway (AI_PROXY_URL + AI_PROXY_TOKEN),
 * which is what powers chat in the app. Both routes below are used by the web
 * client and by the bundled Android APK, so they must stay CORS-friendly:
 * `Access-Control-Allow-Origin: *` is set globally in server.tsx.
 */

import { Hono } from 'hono'

const app = new Hono()

/**
 * Records what actually arrives at the pod. When the app reports a failure that
 * our own code never logged, the request died in the proxy in front of us — and
 * that is a completely different fix from a bad request or a dead upstream.
 * Logging must never break a request, so every call is best-effort.
 */
const REQUEST_LOG = `${process.cwd()}/.tmp/requests.jsonl`

async function logRequest(entry: Record<string, unknown>): Promise<void> {
  try {
    const { appendFile, mkdir } = await import('node:fs/promises')
    await mkdir(`${process.cwd()}/.tmp`, { recursive: true })
    await appendFile(REQUEST_LOG, `${JSON.stringify({ ts: new Date().toISOString(), ...entry })}\n`)
  } catch {
    /* never fail a request because a log line could not be written */
  }
}

/**
 * Reachability probe. The app calls this with GET and POST when a chat request
 * fails, so the error it shows says whether the proxy is blocking the method,
 * the body, or the reply stream.
 */
app.all('/_probe', async (c) => {
  const body = c.req.method === 'POST' ? await c.req.text().catch(() => '') : ''
  const entry = {
    method: c.req.method,
    bytes: body.length,
    ua: (c.req.header('user-agent') || '').slice(0, 70),
    host: c.req.header('host') || '',
    cfRay: c.req.header('cf-ray') || '',
    forwardedFor: (c.req.header('x-forwarded-for') || '').split(',')[0]?.trim() || '',
  }
  await logRequest({ probe: true, ...entry })
  return c.json({ ok: true, ...entry, when: new Date().toISOString() })
})

const AI_BASE = (process.env.AI_PROXY_URL || 'https://studio.shogo.ai/api/ai/v1').replace(/\/$/, '')
const AI_TOKEN = process.env.AI_PROXY_TOKEN || ''

const DEFAULT_MODEL_ID = '4fa677d1-e4a6-4ea1-88b5-e57101e810cd' // Hoshi 2.0

const SYSTEM_PROMPT = `You are Shogo AI, a helpful, capable assistant running inside the user's own app.
You answer clearly and concisely, using markdown for structure and fenced code blocks for code.
If you are unsure about something, say so plainly instead of guessing.`

type ChatMessage = { role: 'user' | 'assistant' | 'system'; content: string | ContentPart[] }

/** OpenAI-compatible content parts: plain text, or an inline image. */
type ContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } }

const MAX_TEXT_CHARS = 24000
const MAX_IMAGE_CHARS = 5_500_000 // ≈4 MB of image bytes, base64-encoded
const MAX_IMAGES = 3
const IMAGE_DATA_URL = /^data:image\/(png|jpe?g|webp|gif);base64,/

function authHeaders(): Record<string, string> {
  return {
    'content-type': 'application/json',
    authorization: `Bearer ${AI_TOKEN}`,
  }
}

/**
 * Accepts either a plain string or OpenAI-style content parts, so the app can
 * attach photos to a turn. Anything unexpected is dropped rather than forwarded:
 * the gateway rejects a malformed body with a bare 400 the user cannot act on.
 */
function sanitizeContent(input: unknown): string | ContentPart[] | null {
  if (typeof input === 'string') {
    return input.trim() ? input.slice(0, MAX_TEXT_CHARS) : null
  }
  if (!Array.isArray(input)) return null

  const parts: ContentPart[] = []
  let images = 0

  for (const raw of input.slice(0, 10)) {
    if (!raw || typeof raw !== 'object') continue
    const part = raw as { type?: unknown; text?: unknown; image_url?: { url?: unknown } }

    if (part.type === 'text' && typeof part.text === 'string') {
      const text = part.text.slice(0, MAX_TEXT_CHARS)
      if (text.trim()) parts.push({ type: 'text', text })
      continue
    }

    if (part.type === 'image_url' && typeof part.image_url?.url === 'string') {
      const url = part.image_url.url
      if (!IMAGE_DATA_URL.test(url)) continue
      if (url.length > MAX_IMAGE_CHARS) continue
      if (images >= MAX_IMAGES) continue
      images++
      parts.push({ type: 'image_url', image_url: { url } })
    }
  }

  return parts.length ? parts : null
}

/** Strip provider-specific fields, clamp sizes, and guarantee a valid shape. */
function sanitizeMessages(input: unknown): ChatMessage[] {
  if (!Array.isArray(input)) return []
  const clean: ChatMessage[] = []
  for (const raw of input.slice(-40)) {
    if (!raw || typeof raw !== 'object') continue
    const { role, content } = raw as { role?: unknown; content?: unknown }
    if (role !== 'user' && role !== 'assistant' && role !== 'system') continue
    const cleanContent = sanitizeContent(content)
    if (!cleanContent) continue
    clean.push({ role, content: cleanContent })
  }
  return clean
}

app.get('/models', async (c) => {
  if (!AI_TOKEN) return c.json({ error: 'AI gateway is not configured on this server' }, 503)
  try {
    const res = await fetch(`${AI_BASE}/models`, { headers: authHeaders() })
    if (!res.ok) {
      return c.json({ error: `AI gateway returned ${res.status}`, models: [] }, 502)
    }
    const body = (await res.json()) as { data?: Array<Record<string, unknown>> }
    // Only models this account can actually call, and only text models: realtime
    // voice models cannot answer a chat turn, and plan-locked ones would look
    // selectable while failing on send.
    const models = (body.data ?? [])
      .filter((m) => m.available !== false && m.kind !== 'live')
      .map((m) => ({
        id: String(m.id),
        name: String(m.display_name ?? m.id),
        provider: String(m.owned_by ?? ''),
      }))
      .sort((a, b) => a.name.localeCompare(b.name))
    return c.json({ models, defaultModel: DEFAULT_MODEL_ID })
  } catch (err) {
    return c.json({ error: `Could not reach the AI gateway: ${(err as Error).message}`, models: [] }, 502)
  }
})

app.post('/chat', async (c) => {
  if (!AI_TOKEN) return c.json({ error: 'AI gateway is not configured on this server' }, 503)

  let payload: { messages?: unknown; model?: unknown; system?: unknown; stream?: unknown } = {}
  try {
    payload = await c.req.json()
  } catch {
    return c.json({ error: 'Request body must be JSON' }, 400)
  }

  const messages = sanitizeMessages(payload.messages)
  if (!messages.length) return c.json({ error: 'At least one message is required' }, 400)

  const requested = typeof payload.model === 'string' ? payload.model.trim() : ''
  // 'auto' lets the app offer one "pick for me" entry that always resolves to a
  // model this account can actually call.
  const model = !requested || requested === 'auto' ? DEFAULT_MODEL_ID : requested
  const system = typeof payload.system === 'string' && payload.system.trim() ? payload.system : SYSTEM_PROMPT

  await logRequest({
    chat: true,
    model,
    messages: messages.length,
    bytes: JSON.stringify(payload).length,
    ua: (c.req.header('user-agent') || '').slice(0, 70),
    cfRay: c.req.header('cf-ray') || '',
  })

  let upstream: Response
  try {
    upstream = await fetch(`${AI_BASE}/chat/completions`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({
        model,
        stream: true,
        // Reasoning-heavy models spend part of the budget thinking, so ask for
        // room for both the reasoning trace and a full answer.
        max_tokens: 4096,
        messages: [{ role: 'system', content: system }, ...messages],
      }),
    })
  } catch (err) {
    return c.json({ error: `Could not reach the AI gateway: ${(err as Error).message}` }, 502)
  }

  if (!upstream.ok || !upstream.body) {
    const detail = await upstream.text().catch(() => '')
    let reason = `AI gateway returned ${upstream.status}`
    try {
      const parsed = JSON.parse(detail) as { error?: { message?: string } | string }
      const msg = typeof parsed.error === 'string' ? parsed.error : parsed.error?.message
      if (msg) reason = msg
    } catch {
      if (detail) reason = detail.slice(0, 300)
    }
    return c.json({ error: reason }, 502)
  }

  // Normalize the provider's OpenAI SSE into our own compact event stream so the
  // client never has to know which upstream served the reply.
  const reader = upstream.body.getReader()
  const decoder = new TextDecoder()
  const encoder = new TextEncoder()
  let buffer = ''
  let cancelled = false

  const stream = new ReadableStream<Uint8Array>({
    // A single controlled loop rather than pull(): a pull() that resolves
    // without enqueuing (which happens on every partial provider frame) can end
    // the response early, cutting the reply off mid-sentence.
    async start(controller) {
      // SSE comment frames keep idle proxies and the server's socket timeout
      // from closing a stream while the model is still thinking.
      const keepAlive = setInterval(() => {
        if (cancelled) return
        try {
          controller.enqueue(encoder.encode(': ping\n\n'))
        } catch {
          /* stream already closed */
        }
      }, 5000)

      try {
        while (!cancelled) {
          const { done, value } = await reader.read()
          if (done) break

          buffer += decoder.decode(value, { stream: true })
          const lines = buffer.split('\n')
          buffer = lines.pop() ?? ''

          let out = ''
          for (const line of lines) {
            const trimmed = line.trim()
            if (!trimmed.startsWith('data:')) continue
            const data = trimmed.slice(5).trim()
            if (!data || data === '[DONE]') continue
            try {
              const chunk = JSON.parse(data) as {
                choices?: Array<{
                  delta?: { content?: string | null; reasoning_content?: string | null }
                  finish_reason?: string | null
                }>
              }
              const choice = chunk.choices?.[0]
              if (!choice) continue
              const delta = choice.delta
              if (delta?.reasoning_content) {
                out += `data: ${JSON.stringify({ type: 'reasoning', text: delta.reasoning_content })}\n\n`
              }
              if (delta?.content) {
                out += `data: ${JSON.stringify({ type: 'delta', text: delta.content })}\n\n`
              }
              if (choice.finish_reason) {
                out += `data: ${JSON.stringify({ type: 'finish', reason: choice.finish_reason })}\n\n`
              }
            } catch {
              // Ignore malformed keep-alive fragments.
            }
          }
          if (out) controller.enqueue(encoder.encode(out))
        }
      } catch {
        // Upstream died mid-flight — close so the client sees a clean end.
      } finally {
        clearInterval(keepAlive)
        if (!cancelled) {
          try {
            controller.enqueue(encoder.encode('data: [DONE]\n\n'))
            controller.close()
          } catch {
            /* stream already closed */
          }
        }
      }
    },
    cancel() {
      cancelled = true
      reader.cancel().catch(() => {})
    },
  })

  // Non-streaming mode: some networks and proxies handle a long-lived SSE
  // response badly (the client then sees a gateway error, not a reply). This
  // path drains the same stream and answers with one plain JSON body.
  if (payload.stream === false) {
    const text = await new Response(stream).text()
    let content = ''
    let reasoning = ''
    let finishReason = ''
    for (const frame of text.split('\n\n')) {
      const line = frame.split('\n').find((l) => l.startsWith('data:'))
      if (!line) continue
      const data = line.slice(5).trim()
      if (!data || data === '[DONE]') continue
      try {
        const event = JSON.parse(data) as { type?: string; text?: string; reason?: string }
        if (event.type === 'delta' && event.text) content += event.text
        else if (event.type === 'reasoning' && event.text) reasoning += event.text
        else if (event.type === 'finish' && event.reason) finishReason = event.reason
      } catch {
        /* ignore a partial frame */
      }
    }
    return c.json({ content, reasoning, finishReason })
  }

  return new Response(stream, {
    headers: {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    },
  })
})

app.get('/info', (c) =>
  c.json({
    app: 'Shogo AI',
    defaultModel: DEFAULT_MODEL_ID,
    aiConfigured: Boolean(AI_TOKEN),
  }),
)

export default app
