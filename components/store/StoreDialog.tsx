'use client'

import { useEffect, useId, useRef } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'

/** A dialog in the store's own colours: a bottom sheet on phones, a centred card on bigger screens. */
export function StoreDialog({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: React.ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  const id = useId()
  useEffect(() => {
    if (!open) return
    const before = document.activeElement as HTMLElement | null
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    requestAnimationFrame(() => (ref.current?.querySelector<HTMLElement>('[autofocus], input, button:not([data-close])') ?? ref.current)?.focus())
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = overflow; before?.focus?.() }
  }, [open, onClose])
  if (!open) return null
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center font-st sm:items-center" role="presentation">
      <div className="absolute inset-0 animate-fade-in bg-black/50 backdrop-blur-[2px]" onClick={onClose} />
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1}
        className={`relative max-h-[92dvh] w-full overflow-y-auto rounded-t-st-lg border border-st-border bg-st-card text-st-text shadow-2xl outline-none animate-slide-up sm:rounded-st-lg ${wide ? 'sm:max-w-2xl' : 'sm:max-w-md'}`}>
        <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-st-border bg-st-card px-5 py-4">
          <h2 id={id} className="text-lg font-bold">{title}</h2>
          <button data-close onClick={onClose} className="-m-1 rounded-full p-1.5 text-st-muted hover:bg-st-primary/10 hover:text-st-text" aria-label="Close"><X className="size-5" /></button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>,
    document.body,
  )
}
