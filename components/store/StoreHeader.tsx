'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Building2, Home, LogIn, Package, ShoppingBag } from 'lucide-react'
import { cn } from '@/lib/shared/cn'
import { initials } from '@/lib/shared/text'
import { useCart } from './Cart'

export function StoreHeader({ name, logo, loggedIn }: { name: string; logo?: string | null; loggedIn: boolean }) {
  const { count, ready } = useCart()
  const pathname = usePathname()
  const [bump, setBump] = useState(false)
  useEffect(() => { if (!ready || !count) return; setBump(true); const t = setTimeout(() => setBump(false), 400); return () => clearTimeout(t) }, [count, ready])
  const link = (href: string, label: string, icon: React.ReactNode) => {
    const on = href === '/' ? pathname === '/' : pathname.startsWith(href)
    return (
      <Link href={href} className={cn('flex items-center gap-2 rounded-st px-3 py-2 text-sm font-medium transition-colors', on ? 'bg-st-primary/10 text-st-primary' : 'text-st-muted hover:text-st-text')}>
        {icon}<span>{label}</span>
      </Link>
    )
  }
  return (
    <header className="sticky top-0 z-40 border-b border-st-border bg-st-surface/90 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-4 px-4 sm:px-6">
        <Link href="/" className="flex min-w-0 items-center gap-2.5">
          {logo ? <img src={logo} alt="" className="size-9 rounded-st object-contain" /> : <span className="grid size-9 place-items-center rounded-st bg-st-primary text-sm font-bold text-st-on-primary">{initials(name)}</span>}
          <span className="truncate text-base font-bold tracking-tight sm:text-lg">{name}</span>
        </Link>
        <nav className="ml-4 hidden items-center gap-1 md:flex">
          {link('/', 'Catalog', <Home className="size-4" />)}
          {link('/about', 'Company', <Building2 className="size-4" />)}
          {loggedIn && link('/orders', 'My orders', <Package className="size-4" />)}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          {!loggedIn && <Link href="/login" className="hidden items-center gap-2 rounded-st px-3 py-2 text-sm font-medium text-st-muted hover:text-st-text sm:flex"><LogIn className="size-4" /> Log in</Link>}
          <Link href="/cart" className={cn('relative flex items-center gap-2 rounded-st bg-st-primary px-3.5 py-2 text-sm font-semibold text-st-on-primary shadow-sm transition-transform hover:brightness-110', bump && 'scale-105')} aria-label={`Cart, ${count} items`}>
            <ShoppingBag className="size-4" />
            <span className="hidden sm:inline">Cart</span>
            {ready && count > 0 && <span className="grid min-w-5 place-items-center rounded-full bg-st-accent px-1.5 text-[11px] font-bold leading-5 text-st-on-accent tabular-nums">{count > 999 ? '999+' : count}</span>}
          </Link>
        </div>
      </div>
      <nav className="flex border-t border-st-border md:hidden">
        {[['/', 'Catalog', <Home key="h" className="size-4" />], ['/about', 'Company', <Building2 key="b" className="size-4" />], loggedIn ? ['/orders', 'Orders', <Package key="p" className="size-4" />] : ['/login', 'Log in', <LogIn key="l" className="size-4" />]].map(([href, label, icon]) => {
          const on = href === '/' ? pathname === '/' : pathname.startsWith(href as string)
          return <Link key={href as string} href={href as string} className={cn('flex flex-1 items-center justify-center gap-1.5 py-2.5 text-xs font-medium', on ? 'text-st-primary' : 'text-st-muted')}>{icon}{label}</Link>
        })}
      </nav>
    </header>
  )
}
