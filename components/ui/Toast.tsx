'use client'

import { createContext, useCallback, useContext, useMemo, useState } from 'react'
import { CheckCircle2, CircleAlert, Info, X } from 'lucide-react'
import { cn } from '@/lib/shared/cn'

type Toast = { id: number; tone: 'success' | 'error' | 'info'; title: string; text?: string }
const Ctx = createContext<{ push: (t: Omit<Toast, 'id'>) => void } | null>(null)

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<Toast[]>([])
  const remove = useCallback((id: number) => setItems((l) => l.filter((t) => t.id !== id)), [])
  const push = useCallback((t: Omit<Toast, 'id'>) => {
    const id = Date.now() + Math.random()
    setItems((l) => [...l.slice(-3), { ...t, id }])
    setTimeout(() => remove(id), t.tone === 'error' ? 6500 : 3500)
  }, [remove])
  const value = useMemo(() => ({ push }), [push])
  const icon = { success: <CheckCircle2 className="size-5 text-emerald-500" />, error: <CircleAlert className="size-5 text-rose-500" />, info: <Info className="size-5 text-sky-500" /> }
  return (
    <Ctx.Provider value={value}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 bottom-4 z-[60] flex flex-col items-center gap-2 px-4 sm:bottom-6 sm:right-6 sm:left-auto sm:items-end" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={cn('pointer-events-auto flex w-full max-w-sm animate-pop-in items-start gap-3 rounded-xl border bg-white px-4 py-3 shadow-lg shadow-zinc-900/5', t.tone === 'error' ? 'border-rose-100' : 'border-zinc-100')}>
            {icon[t.tone]}
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-zinc-900">{t.title}</p>
              {t.text && <p className="mt-0.5 text-[13px] text-zinc-500">{t.text}</p>}
            </div>
            <button onClick={() => remove(t.id)} className="text-zinc-400 hover:text-zinc-600" aria-label="Dismiss"><X className="size-4" /></button>
          </div>
        ))}
      </div>
    </Ctx.Provider>
  )
}

export function useToast() {
  const c = useContext(Ctx)
  if (!c) throw new Error('useToast needs <ToastProvider>')
  return {
    success: (title: string, text?: string) => c.push({ tone: 'success', title, text }),
    error: (title: string, text?: string) => c.push({ tone: 'error', title, text }),
    info: (title: string, text?: string) => c.push({ tone: 'info', title, text }),
  }
}
