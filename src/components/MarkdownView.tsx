import { useMemo, useState, type ReactNode } from 'react'
import { Check, Copy } from 'lucide-react'

interface Block {
  kind: 'code' | 'text'
  lang?: string
  content: string
}

function splitBlocks(source: string): Block[] {
  const blocks: Block[] = []
  const fence = /```([\w+-]*)\n?([\s\S]*?)```/g
  let last = 0
  let match: RegExpExecArray | null
  while ((match = fence.exec(source))) {
    if (match.index > last) blocks.push({ kind: 'text', content: source.slice(last, match.index) })
    blocks.push({ kind: 'code', lang: match[1] || 'code', content: match[2].replace(/\n$/, '') })
    last = match.index + match[0].length
  }
  if (last < source.length) blocks.push({ kind: 'text', content: source.slice(last) })
  if (!blocks.length) blocks.push({ kind: 'text', content: source })
  return blocks
}

/** Inline formatting: `code`, **bold**, *italic*, [links](url). */
function renderInline(text: string, keyPrefix: string) {
  const pattern = /(`[^`]+`)|(\*\*[^*]+\*\*)|(\*[^*\n]+\*)|(\[[^\]]+\]\([^)]+\))/g
  const parts: ReactNode[] = []
  let last = 0
  let match: RegExpExecArray | null
  let i = 0
  while ((match = pattern.exec(text))) {
    if (match.index > last) parts.push(text.slice(last, match.index))
    const token = match[0]
    const key = `${keyPrefix}-${i++}`
    if (token.startsWith('`')) {
      parts.push(
        <code key={key} className="rounded bg-foreground/10 px-1 py-0.5 font-mono text-[0.85em]">
          {token.slice(1, -1)}
        </code>,
      )
    } else if (token.startsWith('**')) {
      parts.push(
        <strong key={key} className="font-semibold">
          {token.slice(2, -2)}
        </strong>,
      )
    } else if (token.startsWith('[')) {
      const link = /\[([^\]]+)\]\(([^)]+)\)/.exec(token)
      parts.push(
        <a
          key={key}
          href={link?.[2] ?? '#'}
          target="_blank"
          rel="noreferrer noopener"
          className="text-primary underline underline-offset-2"
        >
          {link?.[1] ?? token}
        </a>,
      )
    } else {
      parts.push(
        <em key={key} className="italic">
          {token.slice(1, -1)}
        </em>,
      )
    }
    last = match.index + token.length
  }
  if (last < text.length) parts.push(text.slice(last))
  return parts
}

async function writeClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    /* clipboard API blocked — fall back to the selection trick */
  }
  try {
    const area = document.createElement('textarea')
    area.value = text
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.appendChild(area)
    area.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(area)
    return ok
  } catch {
    return false
  }
}

/** Drops an unmatched `**` left behind by a stream that stopped mid-format. */
function sanitizeInline(line: string): string {
  const count = (line.match(/\*\*/g) ?? []).length
  return count % 2 === 1 ? line.replace(/\*\*(?=[^*]*$)/, '') : line
}

const isTableRow = (line: string | undefined) => Boolean(line && line.trim().startsWith('|'))
const isTableDivider = (line: string | undefined) => Boolean(line && /^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(line) && line.includes('-'))

function splitRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim())
}

function TableView({ rows }: { rows: string[][] }) {
  const [head, ...body] = rows
  if (!head) return null
  return (
    <div className="overflow-x-auto overscroll-x-contain rounded-xl border border-border">
      <table className="w-full border-collapse text-[13px]">
        <thead>
          <tr className="bg-muted/50">
            {head.map((cell, i) => (
              <th key={i} className="border-b border-border px-2.5 py-1.5 text-left font-semibold whitespace-nowrap">
                {renderInline(cell, `th-${i}`)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {body.map((row, r) => (
            <tr key={r} className="border-b border-border/50 last:border-0">
              {row.map((cell, c) => (
                <td key={c} className="px-2.5 py-1.5 align-top">
                  {renderInline(cell, `td-${r}-${c}`)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function TextBlock({ content }: { content: string }) {
  const lines = content.replace(/^\n+|\n+$/g, '').split('\n')
  if (!lines.length || (lines.length === 1 && !lines[0].trim())) return null

  const items: ReactNode[] = []
  let i = 0

  while (i < lines.length) {
    const key = `l-${i}`
    const line = sanitizeInline(lines[i])

    if (isTableRow(line) && isTableDivider(lines[i + 1])) {
      const rows: string[][] = []
      let j = i
      while (j < lines.length && isTableRow(lines[j])) {
        if (!isTableDivider(lines[j])) rows.push(splitRow(lines[j]))
        j++
      }
      items.push(<TableView key={`t-${i}`} rows={rows} />)
      i = j
      continue
    }

    const heading = /^(#{1,4})\s+(.*)$/.exec(line)
    if (heading) {
      const size = heading[1].length <= 2 ? 'text-base' : 'text-sm'
      items.push(
        <p key={key} className={`${size} font-semibold text-foreground`}>
          {renderInline(heading[2], key)}
        </p>,
      )
      i++
      continue
    }

    const bullet = /^\s*[-*+]\s+(.*)$/.exec(line)
    if (bullet) {
      items.push(
        <div key={key} className="flex gap-2 pl-1">
          <span className="mt-[0.45em] size-1.5 shrink-0 rounded-full bg-muted-foreground/60" />
          <span>{renderInline(bullet[1], key)}</span>
        </div>,
      )
      i++
      continue
    }

    const numbered = /^\s*(\d+)[.)]\s+(.*)$/.exec(line)
    if (numbered) {
      items.push(
        <div key={key} className="flex gap-2 pl-1">
          <span className="shrink-0 text-muted-foreground">{numbered[1]}.</span>
          <span>{renderInline(numbered[2], key)}</span>
        </div>,
      )
      i++
      continue
    }

    if (/^\s*([-*_])\1{2,}\s*$/.test(line)) {
      items.push(<hr key={key} className="border-border" />)
      i++
      continue
    }

    if (!line.trim()) {
      items.push(<div key={key} className="h-1" />)
      i++
      continue
    }

    items.push(<p key={key}>{renderInline(line, key)}</p>)
    i++
  }

  return <div className="space-y-2">{items}</div>
}

function CodeBlock({ lang, content }: { lang?: string; content: string }) {
  const [status, setStatus] = useState<'idle' | 'copied' | 'failed'>('idle')

  const copy = async () => {
    const ok = await writeClipboard(content)
    setStatus(ok ? 'copied' : 'failed')
    setTimeout(() => setStatus('idle'), 1800)
  }

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card">
      <div className="flex items-center justify-between border-b border-border/70 px-3 py-1">
        <span className="font-mono text-[11px] uppercase tracking-wide text-muted-foreground">{lang}</span>
        <button
          type="button"
          onClick={copy}
          className="flex min-h-9 items-center gap-1 rounded-md px-2 text-[11.5px] text-muted-foreground transition hover:bg-foreground/5 hover:text-foreground"
        >
          {status === 'copied' ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
          {status === 'copied' ? 'Copied' : status === 'failed' ? 'Press & hold' : 'Copy'}
        </button>
      </div>
      <pre className="overflow-x-auto overscroll-x-contain p-3 text-[12.5px] leading-relaxed">
        <code className="font-mono">{content}</code>
      </pre>
    </div>
  )
}

export function MarkdownView({ source }: { source: string }) {
  const blocks = useMemo(() => splitBlocks(source), [source])
  return (
    <div className="space-y-2.5 text-[15px] leading-relaxed break-words">
      {blocks.map((block, i) =>
        block.kind === 'code' ? (
          <CodeBlock key={`b-${i}`} lang={block.lang} content={block.content} />
        ) : (
          <TextBlock key={`b-${i}`} content={block.content} />
        ),
      )}
    </div>
  )
}
