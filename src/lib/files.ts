import type { Attachment } from './types'

const TEXT_EXTENSIONS =
  /\.(txt|md|markdown|json|csv|tsv|js|jsx|ts|tsx|css|html|xml|yml|yaml|py|java|kt|sh|sql|log|ini|toml)$/i

const MAX_TEXT_CHARS = 180_000
/** Phones upload full-resolution photos; that is far more than a model needs. */
const MAX_IMAGE_EDGE = 1280
const IMAGE_QUALITY = 0.82
const MAX_ATTACHMENTS = 3

export function isImageFile(file: File): boolean {
  return file.type.startsWith('image/')
}

export function isTextFile(file: File): boolean {
  if (file.type.startsWith('text/')) return true
  if (file.type === 'application/json') return true
  return TEXT_EXTENSIONS.test(file.name)
}

export function canAccept(count: number): boolean {
  return count < MAX_ATTACHMENTS
}

function newAttachmentId(): string {
  return `att_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
}

/**
 * Photos are re-encoded client-side. A 4 MB camera JPEG becomes ~150 KB, which
 * keeps the request inside the server's limit and stops localStorage filling up.
 */
async function imageToDataUrl(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, MAX_IMAGE_EDGE / Math.max(bitmap.width, bitmap.height))
  const width = Math.max(1, Math.round(bitmap.width * scale))
  const height = Math.max(1, Math.round(bitmap.height * scale))

  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('This device could not process the image')
  ctx.drawImage(bitmap, 0, 0, width, height)
  bitmap.close?.()

  return canvas.toDataURL('image/jpeg', IMAGE_QUALITY)
}

export async function fileToAttachment(file: File): Promise<Attachment> {
  if (isImageFile(file)) {
    return {
      id: newAttachmentId(),
      name: file.name || 'photo.jpg',
      mime: 'image/jpeg',
      kind: 'image',
      data: await imageToDataUrl(file),
      size: file.size,
    }
  }

  if (isTextFile(file)) {
    const text = await file.text()
    return {
      id: newAttachmentId(),
      name: file.name,
      mime: file.type || 'text/plain',
      kind: 'text',
      data: text.slice(0, MAX_TEXT_CHARS),
      size: file.size,
    }
  }

  throw new Error(
    `Can’t read “${file.name}”. Attach a photo or a text/code file (txt, md, csv, json, pdf-free).`,
  )
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}
