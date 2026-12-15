'use client'

import { useState } from 'react'
import { Check, Plus, Settings2 } from 'lucide-react'
import { api, errorText } from '@/lib/client/api'
import { cn } from '@/lib/shared/cn'
import { useToast } from '@/components/ui/Toast'

export type CategoryOpt = { id: string; name: string }

/** Pick any number of categories, or type a new one and add it (saved at once, picked for this product). */
export function CategoryPicker({ storeSlug, all, setAll, value, onChange, disabled }: {
  storeSlug: string; all: CategoryOpt[]; setAll: (c: CategoryOpt[]) => void
  value: string[]; onChange: (ids: string[]) => void; disabled?: boolean
}) {
  const toast = useToast()
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const toggle = (id: string) => onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id])

  async function add(e?: React.FormEvent) {
    e?.preventDefault()
    const n = name.trim().replace(/\s+/g, ' ')
    if (!n) return
    const same = all.find((c) => c.name.toLowerCase() === n.toLowerCase())
    if (same) { if (!value.includes(same.id)) onChange([...value, same.id]); setName(''); return }
    setBusy(true)
    try {
      const r = await api<{ category: CategoryOpt }>(`/api/admin/${storeSlug}/categories`, { body: { name: n } })
      setAll([...all, r.category]); onChange([...value, r.category.id]); setName('')
    } catch (err) { toast.error('Could not add the category', errorText(err)) } finally { setBusy(false) }
  }

  return (
    <div className="space-y-3">
      {all.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {all.map((c) => {
            const on = value.includes(c.id)
            return (
              <button key={c.id} type="button" disabled={disabled} onClick={() => toggle(c.id)} aria-pressed={on}
                className={cn('inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition disabled:opacity-60',
                  on ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-zinc-200 bg-white text-zinc-700 hover:border-zinc-300')}>
                {on && <Check className="size-3" strokeWidth={3} />}{c.name}
              </button>
            )
          })}
        </div>
      ) : <p className="text-xs text-zinc-500">No categories yet. Add your first one below, e.g. Sarees or New arrivals.</p>}
      {!disabled && (
        <div className="flex gap-2">
          <input value={name} onChange={(e) => setName(e.target.value.slice(0, 40))} onKeyDown={(e) => { if (e.key === 'Enter') add(e) }}
            placeholder="New category" aria-label="New category name"
            className="h-9 min-w-0 flex-1 rounded-lg border border-zinc-300 px-3 text-sm outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/15" />
          <button type="button" onClick={() => add()} disabled={busy || !name.trim()}
            className="inline-flex h-9 items-center gap-1 rounded-lg border border-zinc-300 px-3 text-sm font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50">
            <Plus className="size-4" /> Add
          </button>
        </div>
      )}
      <a href={`/admin/${storeSlug}/products/categories`} className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:underline"><Settings2 className="size-3.5" /> Manage categories</a>
    </div>
  )
}
