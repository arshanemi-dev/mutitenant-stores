'use client'

import { useRouter } from 'next/navigation'
import { ChevronsUpDown } from 'lucide-react'
import { initials } from '@/lib/shared/text'

export function StoreSwitcher({ current, stores, logo }: { current: string; stores: Array<{ slug: string; name: string }>; logo?: string | null }) {
  const router = useRouter()
  const store = stores.find((s) => s.slug === current)
  return (
    <label className="relative flex items-center gap-3 rounded-xl border border-zinc-200 bg-zinc-50/60 px-2.5 py-2 hover:bg-zinc-50">
      {logo ? <img src={logo} alt="" className="size-8 rounded-lg bg-white object-contain ring-1 ring-zinc-200" /> : <span className="grid size-8 place-items-center rounded-lg bg-indigo-600 text-xs font-bold text-white">{initials(store?.name ?? '?')}</span>}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold text-zinc-900">{store?.name}</span>
        <span className="block text-[11px] text-zinc-500">{stores.length > 1 ? 'Switch store' : 'Your store'}</span>
      </span>
      {stores.length > 1 && <ChevronsUpDown className="size-4 text-zinc-400" />}
      {stores.length > 1 && (
        <select aria-label="Switch store" className="absolute inset-0 cursor-pointer opacity-0" value={current} onChange={(e) => router.push(`/admin/${e.target.value}`)}>
          {stores.map((s) => <option key={s.slug} value={s.slug}>{s.name}</option>)}
        </select>
      )}
    </label>
  )
}
