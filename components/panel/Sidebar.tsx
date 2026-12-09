'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Menu, X } from 'lucide-react'
import { cn } from '@/lib/shared/cn'
import { Logo } from './AuthShell'

export type NavItem = { href: string; label: string; icon: React.ReactNode; exact?: boolean; badge?: string | number }
export type NavGroup = { label?: string; items: NavItem[] }

export function Sidebar({ nav, switcher, footer }: { nav: NavGroup[]; switcher?: React.ReactNode; footer?: React.ReactNode }) {
  const pathname = usePathname()
  const [open, setOpen] = useState(false)
  useEffect(() => setOpen(false), [pathname])
  const active = (i: NavItem) => (i.exact ? pathname === i.href : pathname === i.href || pathname.startsWith(`${i.href}/`))
  const body = (
    <div className="flex h-full flex-col">
      <div className="flex h-14 items-center justify-between px-5">
        <Link href="/" aria-label="Home"><Logo /></Link>
        <button className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 lg:hidden" onClick={() => setOpen(false)} aria-label="Close menu"><X className="size-5" /></button>
      </div>
      {switcher && <div className="px-3 pb-2 pt-1">{switcher}</div>}
      <nav className="flex-1 space-y-6 overflow-y-auto px-3 py-3 scrollbar-thin" aria-label="Main">
        {nav.map((g, gi) => (
          <div key={gi}>
            {g.label && <p className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">{g.label}</p>}
            <ul className="space-y-0.5">
              {g.items.map((i) => {
                const on = active(i)
                return (
                  <li key={i.href}>
                    <Link
                      href={i.href} aria-current={on ? 'page' : undefined}
                      className={cn('group flex h-9 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors',
                        on ? 'bg-zinc-900 text-white shadow-sm' : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900')}
                    >
                      <span className={cn('shrink-0 [&>svg]:size-[18px]', on ? 'text-white' : 'text-zinc-400 group-hover:text-zinc-600')}>{i.icon}</span>
                      <span className="flex-1 truncate">{i.label}</span>
                      {i.badge !== undefined && i.badge !== 0 && (
                        <span className={cn('rounded-md px-1.5 py-0.5 text-[11px] font-semibold tabular-nums', on ? 'bg-white/15 text-white' : 'bg-indigo-50 text-indigo-700')}>{i.badge}</span>
                      )}
                    </Link>
                  </li>
                )
              })}
            </ul>
          </div>
        ))}
      </nav>
      {footer && <div className="border-t border-zinc-100 p-3">{footer}</div>}
    </div>
  )
  return (
    <>
      <button className="fixed left-3 top-2.5 z-40 rounded-lg p-2 text-zinc-600 hover:bg-zinc-100 lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu">
        <Menu className="size-5" />
      </button>
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 border-r border-zinc-200/70 bg-white lg:block">{body}</aside>
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 animate-fade-in bg-zinc-950/40" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 animate-[slide-in-left_.22s_ease-out] bg-white shadow-2xl">{body}</aside>
        </div>
      )}
    </>
  )
}
