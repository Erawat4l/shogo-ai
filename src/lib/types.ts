export type Role = 'user' | 'assistant'

export interface Message {
  id: string
  role: Role
  content: string
  reasoning?: string
  createdAt: number
  error?: string
  /** Non-fatal note shown in amber, e.g. a reply that hit the length limit. */
  notice?: string
  /** Files the user attached to this turn. */
  attachments?: Attachment[]
}

export interface Attachment {
  id: string
  name: string
  mime: string
  kind: 'image' | 'text'
  /** data URL for images, decoded text for text files. */
  data: string
  size: number
}

export interface Conversation {
  id: string
  title: string
  messages: Message[]
  createdAt: number
  updatedAt: number
}

export interface Settings {
  model: string
  system: string
  theme: 'dark' | 'light'
  apiBase: string
  /**
   * Direct mode: when a provider key is present the app talks to the provider
   * itself instead of through the Shogo server, which sidesteps any proxy
   * between the phone and the pod.
   */
  directKey?: string
  directBase?: string
  directModel?: string
}

export interface ModelInfo {
  id: string
  name: string
  provider: string
}

declare global {
  interface Window {
    __SHOGO_API_BASE__?: string
  }
}
