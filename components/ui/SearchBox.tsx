'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { Search } from 'lucide-react'
import { cn } from '@/lib/shared/cn'
import { Spinner } from './Spinner'

/** Writes ?q= to the URL (debounced) so the server page does the search. */
export function SearchBox({ placeholder = 'Search', param = 'q', className }: { placeholder?: string; param?: string; className?: string }) {
  const router = useRouter()
  const pathname = usePathname()
  const sp = useSearchParams()
  const [value, setValue] = useState(sp.get(param) ?? '')
  const [pending, start] = useTransition()
  const first = useRef(true)
  useEffect(() => {
    if (first.current) { first.current = false; return }
    const t = setTimeout(() => {
      const next = new URLSearchParams(sp.toString())
      if (value.trim()) next.set(param, value.trim()); else next.delete(param)
      next.delete('page')
      start(() => router.replace(`${pathname}${next.size ? `?${next}` : ''}`, { scroll: false }))
    }, 300)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value])
  return (
    <div className={cn('relative w-full sm:w-72', className)}>
      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400">{pending ? <Spinner className="size-4" /> : <Search className="size-4" />}</span>
      <input
        type="search" value={value} onChange={(e) => setValue(e.target.value)} placeholder={placeholder} aria-label={placeholder}
        className="h-9 w-full rounded-lg border border-zinc-200 bg-white pl-9 pr-3 text-sm shadow-xs outline-none placeholder:text-zinc-400 focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10"
      />
    </div>
  )
}

/** Link-style filter chips (?status=…). */
export function FilterTabs({ options, param = 'status', className }: { options: Array<{ value: string; label: string; count?: number }>; param?: string; className?: string }) {
  const router = useRouter()
  const pathname = usePathname()
  const sp = useSearchParams()
  const current = sp.get(param) ?? ''
  return (
    <div className={cn('flex gap-1 overflow-x-auto no-scrollbar', className)} role="tablist">
      {options.map((o) => {
        const active = current === o.value
        return (
          <button
            key={o.value} role="tab" aria-selected={active}
            onClick={() => {
              const next = new URLSearchParams(sp.toString())
              if (o.value) next.set(param, o.value); else next.delete(param)
              next.delete('page')
              router.replace(`${pathname}${next.size ? `?${next}` : ''}`, { scroll: false })
            }}
            className={cn('inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-[13px] font-medium transition',
              active ? 'bg-zinc-900 text-white' : 'text-zinc-600 hover:bg-zinc-100')}
          >
            {o.label}
            {o.count !== undefined && <span className={cn('rounded-md px-1.5 text-[11px] tabular-nums', active ? 'bg-white/15' : 'bg-zinc-100 text-zinc-500')}>{o.count}</span>}
          </button>
        )
      })}
    </div>
  )
}
