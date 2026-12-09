'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'

// The cart lives in the browser (per store). Prices are always re-checked by the server.
export type CartLine = { productId: string; nodeId: string | null; qty: number; title: string; variant: string | null; image: string | null; pricePaise: number; slug: string }
type Ctx = {
  lines: CartLine[]; count: number; ready: boolean
  add: (l: CartLine) => void; setQty: (productId: string, nodeId: string | null, qty: number) => void; remove: (productId: string, nodeId: string | null) => void; clear: () => void
}
const CartCtx = createContext<Ctx | null>(null)
const same = (a: { productId: string; nodeId: string | null }, b: { productId: string; nodeId: string | null }) => a.productId === b.productId && a.nodeId === b.nodeId

export function CartProvider({ storeId, children }: { storeId: string; children: React.ReactNode }) {
  const key = `cart:${storeId}`
  const [lines, setLines] = useState<CartLine[]>([])
  const [ready, setReady] = useState(false)
  useEffect(() => {
    try { setLines(JSON.parse(localStorage.getItem(key) ?? '[]')) } catch { setLines([]) }
    setReady(true)
    const sync = (e: StorageEvent) => { if (e.key === key) { try { setLines(JSON.parse(e.newValue ?? '[]')) } catch {} } }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [key])
  useEffect(() => { if (ready) localStorage.setItem(key, JSON.stringify(lines.slice(0, 100))) }, [lines, ready, key])
  const add = useCallback((l: CartLine) => setLines((all) => {
    const hit = all.find((x) => same(x, l))
    return hit ? all.map((x) => (same(x, l) ? { ...x, ...l, qty: Math.min(100000, x.qty + l.qty) } : x)) : [...all, l]
  }), [])
  const setQty = useCallback((productId: string, nodeId: string | null, qty: number) => setLines((all) => all.map((x) => (same(x, { productId, nodeId }) ? { ...x, qty: Math.max(1, Math.min(100000, qty)) } : x))), [])
  const remove = useCallback((productId: string, nodeId: string | null) => setLines((all) => all.filter((x) => !same(x, { productId, nodeId }))), [])
  const clear = useCallback(() => setLines([]), [])
  const value = useMemo(() => ({ lines, count: lines.reduce((s, l) => s + l.qty, 0), ready, add, setQty, remove, clear }), [lines, ready, add, setQty, remove, clear])
  return <CartCtx.Provider value={value}>{children}</CartCtx.Provider>
}

export function useCart() {
  const c = useContext(CartCtx)
  if (!c) throw new Error('useCart needs <CartProvider>')
  return c
}
