import { Camera, Check, FolderOpen, Image as ImageIcon } from 'lucide-react'
import { Sheet, SheetContent } from './ui/sheet'
import type { ModelInfo } from '../lib/types'

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  models: ModelInfo[]
  selected: string
  onSelectModel: (id: string) => void
  onBrowseFiles: () => void
  onCamera: () => void
  onPhotoLibrary: () => void
}

export function AttachSheet({
  open,
  onOpenChange,
  models,
  selected,
  onSelectModel,
  onBrowseFiles,
  onCamera,
  onPhotoLibrary,
}: Props) {
  const options = [{ id: 'auto', name: 'Auto', provider: 'Best available model' }, ...models]

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="max-h-[82dvh] gap-0 overflow-y-auto pb-6">
        <div className="mx-auto h-1 w-10 shrink-0 rounded-full bg-white/15" />

        <div className="mt-3">
          <div className="px-1 pb-1 text-[11px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">
            Model
          </div>
          <div className="max-h-[38dvh] overflow-y-auto">
            {options.map((model) => {
              const active = model.id === selected
              return (
                <button
                  key={model.id}
                  type="button"
                  onClick={() => {
                    onSelectModel(model.id)
                    onOpenChange(false)
                  }}
                  className="flex w-full items-center gap-3 rounded-xl px-2 py-2.5 text-left transition active:bg-white/[0.06]"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] leading-tight">{model.name}</span>
                    <span className="mt-0.5 block truncate text-[11.5px] leading-tight text-muted-foreground">
                      {model.provider}
                    </span>
                  </span>
                  {active ? <Check className="size-4 shrink-0 text-primary" /> : null}
                </button>
              )
            })}
          </div>
        </div>

        <div className="mt-3 border-t border-white/[0.07] pt-3">
          <div className="px-1 pb-1 text-[11px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">
            Attach
          </div>
          {[
            { icon: FolderOpen, title: 'Browse files', subtitle: 'Any file type', run: onBrowseFiles },
            { icon: Camera, title: 'Camera', subtitle: 'Photo or video', run: onCamera },
            { icon: ImageIcon, title: 'Photo library', subtitle: 'Photos and videos', run: onPhotoLibrary },
          ].map(({ icon: Icon, title, subtitle, run }) => (
            <button
              key={title}
              type="button"
              onClick={() => {
                onOpenChange(false)
                run()
              }}
              className="flex w-full items-center gap-3.5 rounded-xl px-2 py-3 text-left transition active:bg-white/[0.06]"
            >
              <span className="grid size-9 shrink-0 place-items-center rounded-xl border border-white/[0.07] bg-[var(--surface-1)]">
                <Icon className="size-[17px] text-foreground/80" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] leading-tight">{title}</span>
                <span className="mt-0.5 block text-[11.5px] leading-tight text-muted-foreground">
                  {subtitle}
                </span>
              </span>
            </button>
          ))}
        </div>
      </SheetContent>
    </Sheet>
  )
}
