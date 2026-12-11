'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Building2, ChevronDown, Heart, LayoutGrid, LogIn, LogOut, Package, ShoppingBag, UserRound } from 'lucide-react'
import { api } from '@/lib/client/api'
import { cn } from '@/lib/shared/cn'
import { initials } from '@/lib/shared/text'
import { useCart } from './Cart'
import { useWishlist } from './Wishlist'

type Customer = { name: string; login: string } | null

const isOn = (pathname: string, href: string) => (href === '/' ? pathname === '/' || pathname.startsWith('/p/') : pathname.startsWith(href))

async function logout() {
  await api('/api/store/auth/logout', { body: {} }).catch(() => undefined)
  window.location.assign('/')
}

export function StoreHeader({ name, logo, customer }: { name: string; logo?: string | null; customer: Customer }) {
  const { count, ready } = useCart()
  const wish = useWishlist()
  const pathname = usePathname()
  const [bump, setBump] = useState(false)
  useEffect(() => { if (!ready || !count) return; setBump(true); const t = setTimeout(() => setBump(false), 400); return () => clearTimeout(t) }, [count, ready])
  const loggedIn = !!customer
  const saved = wish.ids.size

  const link = (href: string, label: string, icon: React.ReactNode, badge?: number) => (
    <Link href={href} className={cn('flex items-center gap-2 rounded-st px-3 py-2 text-sm font-medium transition-colors', isOn(pathname, href) ? 'bg-st-primary/10 text-st-primary' : 'text-st-muted hover:text-st-text')}>
      {icon}<span>{label}</span>
      {!!badge && <span className="grid min-w-5 place-items-center rounded-full bg-st-primary/10 px-1.5 text-[11px] font-bold leading-5 text-st-primary tabular-nums">{badge}</span>}
    </Link>
  )

  return (
    <header className="sticky top-0 z-40 border-b border-st-border bg-st-surface/90 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-4 px-4 sm:px-6">
        <Link href="/" className="flex min-w-0 items-center gap-2.5">
          {logo ? <img src={logo} alt="" className="size-9 rounded-st object-contain" /> : <span className="grid size-9 place-items-center rounded-st bg-st-primary text-sm font-bold text-st-on-primary">{initials(name)}</span>}
          <span className="truncate text-base font-bold tracking-tight sm:text-lg">{name}</span>
        </Link>
        <nav className="ml-4 hidden items-center gap-1 md:flex">
          {link('/', 'Products', <LayoutGrid className="size-4" />)}
          {loggedIn ? (
            <>
              {link('/wishlist', 'Wishlist', <Heart className="size-4" />, saved)}
              {link('/orders', 'My orders', <Package className="size-4" />)}
            </>
          ) : link('/about', 'Company', <Building2 className="size-4" />)}
        </nav>
        <div className="ml-auto flex items-center gap-1 sm:gap-2">
          {/* Phones: the menu lives in this bar as icons (logo = Products; orders and details are in the profile menu) */}
          {loggedIn ? (
            <Link href="/wishlist" aria-label={`Wishlist, ${saved} saved`} className={cn('relative grid size-10 place-items-center rounded-full text-st-muted transition-colors hover:bg-st-primary/5 hover:text-st-text md:hidden', isOn(pathname, '/wishlist') && 'text-st-primary')}>
              <Heart className="size-5" />
              {saved > 0 && <span className="absolute right-0.5 top-0.5 grid min-w-4 place-items-center rounded-full bg-st-primary px-1 text-[10px] font-bold leading-4 text-st-on-primary tabular-nums">{saved > 99 ? '99+' : saved}</span>}
            </Link>
          ) : (
            <Link href="/about" aria-label="Company details" className={cn('relative grid size-10 place-items-center rounded-full text-st-muted transition-colors hover:bg-st-primary/5 hover:text-st-text md:hidden', isOn(pathname, '/about') && 'text-st-primary')}><Building2 className="size-5" /></Link>
          )}
          {!loggedIn && <Link href="/login" aria-label="Log in" className="flex items-center gap-2 rounded-st px-2.5 py-2 text-sm font-medium text-st-muted hover:text-st-text sm:px-3"><LogIn className="size-5 sm:size-4" /><span className="hidden sm:inline">Log in</span></Link>}
          <Link href="/cart" className={cn('relative flex items-center gap-2 rounded-st bg-st-primary px-3.5 py-2 text-sm font-semibold text-st-on-primary shadow-sm transition-transform hover:brightness-110', bump && 'scale-105')} aria-label={`Cart, ${count} items`}>
            <ShoppingBag className="size-4" />
            <span className="hidden sm:inline">Cart</span>
            {ready && count > 0 && <span className="grid min-w-5 place-items-center rounded-full bg-st-accent px-1.5 text-[11px] font-bold leading-5 text-st-on-accent tabular-nums">{count > 999 ? '999+' : count}</span>}
          </Link>
          {customer && <ProfileMenu customer={customer} saved={saved} />}
        </div>
      </div>
    </header>
  )
}

/** Profile icon: opens on hover (mouse) or tap (touch / keyboard). */
function ProfileMenu({ customer, saved }: { customer: NonNullable<Customer>; saved: number }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pathname = usePathname()
  useEffect(() => setOpen(false), [pathname])
  useEffect(() => {
    if (!open) return
    const out = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('pointerdown', out)
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('pointerdown', out); document.removeEventListener('keydown', esc) }
  }, [open])
  const enter = (e: React.PointerEvent) => { if (e.pointerType !== 'mouse') return; if (closeTimer.current) clearTimeout(closeTimer.current); setOpen(true) }
  const leave = (e: React.PointerEvent) => { if (e.pointerType !== 'mouse') return; closeTimer.current = setTimeout(() => setOpen(false), 180) }
  const label = customer.name || 'My account'

  const item = (href: string, icon: React.ReactNode, title: string, hint: string, badge?: number) => (
    <Link href={href} role="menuitem" className={cn('flex items-start gap-3 rounded-st px-3 py-2.5 transition-colors hover:bg-st-primary/5', pathname.startsWith(href) && 'bg-st-primary/5')}>
      <span className="mt-0.5 text-st-primary">{icon}</span>
      <span className="min-w-0 flex-1"><span className="block text-sm font-medium">{title}</span><span className="block text-xs text-st-muted">{hint}</span></span>
      {!!badge && <span className="rounded-full bg-st-primary/10 px-1.5 text-[11px] font-bold leading-5 text-st-primary">{badge}</span>}
    </Link>
  )

  return (
    <div ref={box} className="relative" onPointerEnter={enter} onPointerLeave={leave}>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open} aria-label="Your account"
        className="flex items-center gap-1.5 rounded-full border border-st-border bg-st-card p-1 pr-2 transition hover:border-st-primary/50">
        <span className="grid size-8 place-items-center rounded-full bg-st-primary/10 text-xs font-bold text-st-primary">{customer.name ? initials(customer.name) : <UserRound className="size-4" />}</span>
        <ChevronDown className={cn('size-4 text-st-muted transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-full z-50 mt-2 w-72 max-w-[calc(100vw-2rem)] origin-top-right animate-pop-menu rounded-st-lg border border-st-border bg-st-card p-2 shadow-xl shadow-black/10">
          <div className="border-b border-st-border px-3 pb-3 pt-1.5">
            <p className="truncate text-sm font-semibold">{label}</p>
            <p className="truncate text-xs text-st-muted">{customer.login}</p>
          </div>
          <div className="py-1.5">
            {item('/account', <UserRound className="size-4" />, 'My details', 'Your name, shop, GSTIN and addresses')}
            {item('/about', <Building2 className="size-4" />, 'Company details', 'Who you are buying from')}
            {item('/wishlist', <Heart className="size-4" />, 'Wishlist', 'Products you saved', saved)}
            {item('/orders', <Package className="size-4" />, 'My orders', 'Quotations, orders and bills')}
          </div>
          <button type="button" role="menuitem" onClick={logout} className="flex w-full items-center gap-3 rounded-st border-t border-st-border px-3 py-2.5 text-sm text-st-muted transition-colors hover:bg-rose-50 hover:text-rose-600">
            <LogOut className="size-4" /> Log out
          </button>
        </div>
      )}
    </div>
  )
}
