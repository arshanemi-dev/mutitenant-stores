'use client'

import { useEffect, useState } from 'react'
import { api } from '@/lib/client/api'
import type { CartLine } from './Cart'

export type PricedLine = { productId: string; nodeId: string | null; qty: number; title: string; slug: string; sku: string; variantLabel: string | null; unitPricePaise: number; linePaise: number; image: string | null; stock: number | null; minOrderQty: number; unit: string; problem: string | null; warning: string | null }
export type Totals = { subtotalPaise: number; cgstPaise: number; sgstPaise: number; igstPaise: number; roundOffPaise: number; totalPaise: number; intraState: boolean }
export type Priced = { lines: PricedLine[]; totals: Totals; priceMode: 'exclusive' | 'inclusive'; gstCharged: boolean; sellerState: string }

/** Asks the server for current prices, stock and GST whenever the cart (or delivery state) changes. */
export function usePricedCart(lines: CartLine[], ready: boolean, stateCode?: string) {
  const [data, setData] = useState<Priced | null>(null)
  const [loading, setLoading] = useState(true)
  const [nonce, setNonce] = useState(0)
  const key = JSON.stringify(lines.map((l) => [l.productId, l.nodeId, l.qty])) + (stateCode ?? '')
  useEffect(() => {
    if (!ready) return
    if (!lines.length) { setData(null); setLoading(false); return }
    const ctrl = new AbortController()
    setLoading(true)
    const t = setTimeout(() => {
      api<Priced>('/api/store/cart', { body: { items: lines.map((l) => ({ productId: l.productId, nodeId: l.nodeId, qty: l.qty })), stateCode }, signal: ctrl.signal })
        .then((d) => { setData(d); setLoading(false) }).catch(() => { if (!ctrl.signal.aborted) setLoading(false) })
    }, 200)
    return () => { clearTimeout(t); ctrl.abort() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, ready, nonce])
  return { data, loading, refresh: () => setNonce((n) => n + 1) }
}
