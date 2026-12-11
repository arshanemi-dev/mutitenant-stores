'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { api, ApiClientError } from '@/lib/client/api'

// The cart (plans/16 §2).
//  • Before the buyer shares, it lives in this browser (localStorage, per store).
//  • Once the buyer has an OPEN ORDER, the cart is that order: every add / change / remove is saved
//    to it straight away, so the seller always sees the latest. Prices always come from the server.

export type CartLine = { productId: string; nodeId: string | null; qty: number; title: string; variant: string | null; image: string | null; pricePaise: number; slug: string | null }
export type OpenOrder = {
  id: string; orderNo: string; version: number; totalPaise: number; discountPaise: number
  lines: Array<{ itemId: string; productId: string; nodeId: string | null; qty: number; title: string; variant: string | null; image: string | null; slug: string | null; unitPricePaise: number; discountPct: number; totalPaise: number }>
}
type Ctx = {
  lines: CartLine[]; count: number; ready: boolean; open: OpenOrder | null; saving: boolean; error: string | null
  /** Bumps after every save to the open order (pages refresh their totals on it). */
  syncs: number
  qtyOf: (productId: string, nodeId: string | null) => number
  add: (l: CartLine) => void
  setQty: (productId: string, nodeId: string | null, qty: number) => void
  remove: (productId: string, nodeId: string | null) => void
  clearLocal: () => void
}
const CartCtx = createContext<Ctx | null>(null)
const keyOf = (p: string, n: string | null) => `${p}:${n ?? ''}`
const fromOpen = (o: OpenOrder): CartLine[] => o.lines.map((l) => ({ productId: l.productId, nodeId: l.nodeId, qty: l.qty, title: l.title, variant: l.variant, image: l.image, pricePaise: l.unitPricePaise, slug: l.slug }))

export function CartProvider({ storeId, initialOpen, children }: { storeId: string; initialOpen: OpenOrder | null; children: React.ReactNode }) {
  const storageKey = `cart:${storeId}`
  const [local, setLocal] = useState<CartLine[]>([])
  const [open, setOpen] = useState<OpenOrder | null>(initialOpen)
  const [openLines, setOpenLines] = useState<CartLine[]>(initialOpen ? fromOpen(initialOpen) : [])
  const [ready, setReady] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [syncs, setSyncs] = useState(0)
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>())
  const inflight = useRef(0)

  // The server is the truth for the open order: take its newer state whenever the page sends one.
  useEffect(() => {
    setOpen((cur) => (initialOpen?.id === cur?.id && (initialOpen?.version ?? 0) <= (cur?.version ?? 0) ? cur : initialOpen))
    if (initialOpen) setOpenLines((cur) => (inflight.current ? cur : fromOpen(initialOpen)))
    else setOpenLines([])
  }, [initialOpen])

  useEffect(() => {
    let saved: CartLine[] = []
    try { saved = JSON.parse(localStorage.getItem(storageKey) ?? '[]') } catch { saved = [] }
    setLocal(saved)
    setReady(true)
    const sync = (e: StorageEvent) => { if (e.key === storageKey) { try { setLocal(JSON.parse(e.newValue ?? '[]')) } catch {} } }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [storageKey])
  useEffect(() => { if (ready) localStorage.setItem(storageKey, JSON.stringify(local.slice(0, 100))) }, [local, ready, storageKey])

  /** Saves one product's quantity to the open order (debounced per product; the last tap wins). */
  const pushToOpen = useCallback((productId: string, nodeId: string | null, qty: number) => {
    const k = keyOf(productId, nodeId)
    const t = timers.current.get(k)
    if (t) clearTimeout(t)
    timers.current.set(k, setTimeout(async () => {
      timers.current.delete(k)
      inflight.current++
      setSaving(true); setError(null)
      try {
        const r = await api<{ order: OpenOrder | null }>('/api/store/orders/open/items', { body: { productId, nodeId, qty, mode: 'set' } })
        inflight.current--
        setOpen(r.order)
        if (!inflight.current && !timers.current.size) setOpenLines(r.order ? fromOpen(r.order) : [])
        setSyncs((n) => n + 1)
      } catch (e) {
        inflight.current--
        if (e instanceof ApiClientError && e.code === 'NO_OPEN_ORDER') { setOpen(null); setOpenLines([]); setSyncs((n) => n + 1) }
        setError(e instanceof Error ? e.message : 'Could not save')
      } finally {
        if (!inflight.current) setSaving(false)
      }
    }, 350))
  }, [])

  // Items added on this device before logging in join the open order once there is one.
  const openLinesRef = useRef(openLines)
  openLinesRef.current = openLines
  useEffect(() => {
    if (!ready || !open || !local.length) return
    const moving = local
    setLocal([])
    const next = openLinesRef.current.map((l) => ({ ...l }))
    for (const l of moving) {
      const hit = next.find((x) => keyOf(x.productId, x.nodeId) === keyOf(l.productId, l.nodeId))
      const qty = (hit?.qty ?? 0) + l.qty
      if (hit) hit.qty = qty; else next.push({ ...l })
      pushToOpen(l.productId, l.nodeId, qty)
    }
    setOpenLines(next)
  }, [ready, open, local, pushToOpen])

  const lines = open ? openLines : local
  const qtyOf = useCallback((p: string, n: string | null) => lines.find((l) => keyOf(l.productId, l.nodeId) === keyOf(p, n))?.qty ?? 0, [lines])

  const setQty = useCallback((productId: string, nodeId: string | null, qty: number) => {
    const q = Math.max(0, Math.min(100000, Math.trunc(qty)))
    const k = keyOf(productId, nodeId)
    const apply = (all: CartLine[]) => (q === 0 ? all.filter((l) => keyOf(l.productId, l.nodeId) !== k) : all.map((l) => (keyOf(l.productId, l.nodeId) === k ? { ...l, qty: q } : l)))
    if (open) { setOpenLines(apply); pushToOpen(productId, nodeId, q) }
    else setLocal(apply)
  }, [open, pushToOpen])

  const add = useCallback((l: CartLine) => {
    const k = keyOf(l.productId, l.nodeId)
    const merge = (all: CartLine[]) => {
      const hit = all.find((x) => keyOf(x.productId, x.nodeId) === k)
      return hit ? all.map((x) => (keyOf(x.productId, x.nodeId) === k ? { ...x, qty: Math.min(100000, x.qty + l.qty) } : x)) : [...all, l]
    }
    if (open) {
      const current = openLines.find((x) => keyOf(x.productId, x.nodeId) === k)?.qty ?? 0
      setOpenLines(merge)
      pushToOpen(l.productId, l.nodeId, current + l.qty)
    } else setLocal(merge)
  }, [open, openLines, pushToOpen])

  const remove = useCallback((p: string, n: string | null) => setQty(p, n, 0), [setQty])
  const clearLocal = useCallback(() => { setLocal([]); localStorage.setItem(storageKey, '[]') }, [storageKey])

  const value = useMemo<Ctx>(() => ({
    lines, count: lines.reduce((s, l) => s + l.qty, 0), ready, open, saving, error, syncs, qtyOf, add, setQty, remove, clearLocal,
  }), [lines, ready, open, saving, error, syncs, qtyOf, add, setQty, remove, clearLocal])
  return <CartCtx.Provider value={value}>{children}</CartCtx.Provider>
}

export function useCart() {
  const c = useContext(CartCtx)
  if (!c) throw new Error('useCart needs <CartProvider>')
  return c
}
