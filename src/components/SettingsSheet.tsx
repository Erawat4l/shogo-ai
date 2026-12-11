import { useEffect, useState } from 'react'
import { CheckCircle2, Loader2, XCircle } from 'lucide-react'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { fetchModels } from '../lib/api'
import { DEFAULT_SYSTEM } from '../lib/storage'
import type { ModelInfo, Settings } from '../lib/types'

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  settings: Settings
  models: ModelInfo[]
  onSave: (settings: Settings) => void
}

type TestState = { status: 'idle' | 'loading' | 'ok' | 'error'; detail?: string }

export function SettingsSheet({ open, onOpenChange, settings, models, onSave }: Props) {
  const [draft, setDraft] = useState<Settings>(settings)
  const [test, setTest] = useState<TestState>({ status: 'idle' })

  useEffect(() => {
    if (open) {
      setDraft(settings)
      setTest({ status: 'idle' })
    }
  }, [open, settings])

  const runTest = async () => {
    setTest({ status: 'loading' })
    try {
      const { models: found } = await fetchModels(draft.apiBase)
      setTest({ status: 'ok', detail: `${found.length} models available` })
    } catch (err) {
      setTest({ status: 'error', detail: (err as Error).message })
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="flex w-[92%] max-w-md flex-col p-0">
        <SheetHeader className="border-b border-border px-4 py-3">
          <SheetTitle className="text-left text-base">Settings</SheetTitle>
        </SheetHeader>

        <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4">
          <div className="space-y-1.5">
            <Label htmlFor="model">Model</Label>
            <select
              id="model"
              value={draft.model}
              onChange={(e) => setDraft({ ...draft, model: e.target.value })}
              className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {models.length === 0 ? <option value={draft.model}>{draft.model}</option> : null}
              {models.map((model) => (
                <option key={model.id} value={model.id}>
                  {model.name}
                  {model.provider ? ` · ${model.provider}` : ''}
                </option>
              ))}
            </select>
            <p className="text-[11.5px] text-muted-foreground">Used for new replies in this chat.</p>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="system">System prompt</Label>
            <Textarea
              id="system"
              value={draft.system}
              rows={4}
              onChange={(e) => setDraft({ ...draft, system: e.target.value })}
              className="text-[13px]"
            />
            <button
              type="button"
              onClick={() => setDraft({ ...draft, system: DEFAULT_SYSTEM })}
              className="text-[11.5px] text-muted-foreground underline underline-offset-2 hover:text-foreground"
            >
              Reset to default
            </button>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="apiBase">Server URL</Label>
            <Input
              id="apiBase"
              value={draft.apiBase}
              placeholder="https://your-app-host (blank = this host)"
              onChange={(e) => setDraft({ ...draft, apiBase: e.target.value })}
            />
            <p className="text-[11.5px] text-muted-foreground">
              Where the AI backend lives. Leave blank when using the web app.
            </p>
            <div className="flex items-center gap-2 pt-1">
              <Button type="button" variant="outline" size="sm" onClick={runTest} disabled={test.status === 'loading'}>
                {test.status === 'loading' ? <Loader2 className="size-3.5 animate-spin" /> : null}
                Test connection
              </Button>
              {test.status === 'ok' ? (
                <span className="flex items-center gap-1 text-[12px] text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="size-3.5" /> {test.detail}
                </span>
              ) : null}
              {test.status === 'error' ? (
                <span className="flex items-start gap-1 text-[12px] text-destructive">
                  <XCircle className="mt-0.5 size-3.5 shrink-0" />
                  <span className="break-all">{test.detail}</span>
                </span>
              ) : null}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label>Appearance</Label>
            <div className="flex gap-2">
              {(['dark', 'light'] as const).map((theme) => (
                <Button
                  key={theme}
                  type="button"
                  size="sm"
                  variant={draft.theme === theme ? 'default' : 'outline'}
                  onClick={() => setDraft({ ...draft, theme })}
                  className="flex-1 capitalize"
                >
                  {theme}
                </Button>
              ))}
            </div>
          </div>

          <div className="rounded-lg border border-border bg-muted/40 p-3 text-[11.5px] leading-relaxed text-muted-foreground">
            <div className="font-medium text-foreground">Shogo AI · Android</div>
            Chats are stored on this device only. The server never keeps your history.
          </div>
        </div>

        <div className="border-t border-border px-4 py-3">
          <Button
            className="w-full"
            onClick={() => {
              onSave(draft)
              onOpenChange(false)
            }}
          >
            Save
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  )
}
