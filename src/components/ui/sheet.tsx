import { useState, createContext, useContext, type HTMLAttributes, type ReactNode } from 'react'
import { cn } from '@/lib/cn'
import { X } from 'lucide-react'

const SheetContext = createContext<{ open: boolean; setOpen: (v: boolean) => void }>({
  open: false,
  setOpen: () => {},
})

interface SheetProps {
  open?: boolean
  defaultOpen?: boolean
  onOpenChange?: (open: boolean) => void
  children?: ReactNode
}

export function Sheet({ open: controlledOpen, defaultOpen = false, onOpenChange, children }: SheetProps) {
  const [internalOpen, setInternalOpen] = useState(defaultOpen)
  const open = controlledOpen ?? internalOpen
  const setOpen = (v: boolean) => {
    setInternalOpen(v)
    onOpenChange?.(v)
  }
  return (
    <SheetContext.Provider value={{ open, setOpen }}>
      {children}
    </SheetContext.Provider>
  )
}

export function SheetTrigger({ children, className, ...props }: HTMLAttributes<HTMLButtonElement>) {
  const { setOpen } = useContext(SheetContext)
  return (
    <button className={className} onClick={() => setOpen(true)} {...props}>{children}</button>
  )
}

interface SheetContentProps extends HTMLAttributes<HTMLDivElement> {
  side?: 'left' | 'right' | 'bottom'
}

export function SheetContent({ className, children, side = 'right', ...props }: SheetContentProps) {
  const { open, setOpen } = useContext(SheetContext)
  if (!open) return null

  const placement =
    side === 'left'
      ? 'left-0 inset-y-0 border-r w-3/4 max-w-sm'
      : side === 'right'
        ? 'right-0 inset-y-0 border-l w-3/4 max-w-sm'
        : 'inset-x-0 bottom-0 w-full rounded-t-[22px] border-t'

  return (
    <div className="fixed inset-0 z-50">
      <div className="fixed inset-0 bg-black/60" onClick={() => setOpen(false)} />
      <div
        className={cn(
          'fixed z-50 flex flex-col gap-4 bg-background p-5 shadow-lg',
          placement,
          className,
        )}
        {...props}
      >
        <button
          aria-label="Close"
          className="absolute right-2 top-2 flex size-10 items-center justify-center rounded-lg opacity-70 transition hover:bg-accent hover:opacity-100"
          onClick={() => setOpen(false)}
        >
          <X size={18} />
        </button>
        {children}
      </div>
    </div>
  )
}

export function SheetHeader({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('flex flex-col gap-2', className)} {...props} />
}

export function SheetTitle({ className, ...props }: HTMLAttributes<HTMLHeadingElement>) {
  return <h2 className={cn('text-lg font-semibold', className)} {...props} />
}
