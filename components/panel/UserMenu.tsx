'use client'

import { useEffect, useRef, useState } from 'react'
import { ChevronDown, LogOut } from 'lucide-react'
import { api } from '@/lib/client/api'
import { initials } from '@/lib/shared/text'

export function UserMenu({ user }: { user: { name: string; email: string; role: string } }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [])
  async function logout() {
    await api('/api/auth/logout', { body: {} }).catch(() => undefined)
    // A store's own address has its panel login at /admin/login; /admin sends each host to the right one.
    window.location.assign(user.role === 'master_admin' ? '/login' : '/admin')
  }
  return (
    <div className="relative" ref={ref}>
      <button onClick={() => setOpen((o) => !o)} className="flex items-center gap-2.5 rounded-xl py-1 pl-1 pr-2 hover:bg-zinc-100" aria-expanded={open} aria-haspopup="menu">
        <span className="grid size-8 place-items-center rounded-full bg-gradient-to-br from-zinc-700 to-zinc-900 text-xs font-semibold text-white">{initials(user.name)}</span>
        <span className="hidden text-left sm:block">
          <span className="block text-[13px] font-semibold leading-tight text-zinc-900">{user.name}</span>
          <span className="block text-[11px] leading-tight text-zinc-500">{user.role === 'master_admin' ? 'Master admin' : 'Store admin'}</span>
        </span>
        <ChevronDown className="size-4 text-zinc-400" />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-full mt-2 w-60 animate-pop-in rounded-xl border border-zinc-200 bg-white p-1.5 shadow-xl shadow-zinc-900/5">
          <div className="px-3 py-2">
            <p className="truncate text-sm font-medium text-zinc-900">{user.name}</p>
            <p className="truncate text-xs text-zinc-500">{user.email}</p>
          </div>
          <div className="my-1 h-px bg-zinc-100" />
          <button role="menuitem" onClick={logout} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-rose-600 hover:bg-rose-50">
            <LogOut className="size-4" /> Log out
          </button>
        </div>
      )}
    </div>
  )
}
