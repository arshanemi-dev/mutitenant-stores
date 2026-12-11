'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { AlertTriangle, ImageOff, Minus, Plus, RotateCcw, Save, Search, Share2, Trash2 } from 'lucide-react'
import { api, ApiClientError, errorText } from '@/lib/client/api'
import { cn } from '@/lib/shared/cn'
import { computeBill } from '@/lib/shared/gst'
import { formatINR, paiseToInput, toPaise } from '@/lib/shared/money'
import { priceQuote } from '@/lib/shared/quote'
import { Button } from '@/components/ui/Button'
import { Card, CardHeader } from '@/components/ui/Card'
import { Modal } from '@/components/ui/Modal'
import { Spinner } from '@/components/ui/Spinner'
import { useToast } from '@/components/ui/Toast'

export type QuoteRow = {
  id?: string; productId: string; nodeId: string | null; title: string; variant: string | null; sku: string; image: string | null
  qty: number; rate: string; listPricePaise: number | null; discountPct: string; gstRate: number; stock: number | null
}
type Found = { productId: string; nodeId: string | null; title: string; label: string | null; sku: string; pricePaise: number; gstRate: number; stock: number | null; image: string | null }

const num = (s: string) => { const n = Number(s); return Number.isFinite(n) ? n : 0 }

/** The seller's editor for an open order (plans/16 §2): quantity, rate, % off per line, add/remove, order discount, note. */
export function QuoteEditor({ storeSlug, orderId, orderNo, version, rows: initialRows, discount: initialDiscount, sellerNote, pricing, buyer, quoteUrl }: {
  storeSlug: string; orderId: string; orderNo: string; version: number; rows: QuoteRow[]
  discount: { kind: 'none' | 'pct' | 'amount'; value: string }; sellerNote: string
  pricing: { mode: 'exclusive' | 'inclusive'; sellerState: string; placeOfSupply: string; charged: boolean; roundOff: boolean }
  buyer: { mobile: string | null; name: string }; quoteUrl: string
}) {
  const router = useRouter()
  const toast = useToast()
  const [rows, setRows] = useState(initialRows)
  const [discount, setDiscount] = useState(initialDiscount)
  const [note, setNote] = useState(sellerNote)
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  const [stale, setStale] = useState(false)
  const [shareOpen, setShareOpen] = useState(false)

  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  const edit = (i: number, patch: Partial<QuoteRow>) => { setRows((r) => r.map((x, k) => (k === i ? { ...x, ...patch } : x))); setDirty(true) }
  const removeRow = (i: number) => { setRows((r) => r.filter((_, k) => k !== i)); setDirty(true) }

  const calc = useMemo(() => {
    const q = priceQuote(rows.map((r) => ({ unitPaise: toPaise(r.rate) ?? 0, qty: r.qty, discountPct: num(r.discountPct) })),
      discount.kind === 'none' ? { kind: null, value: 0 } : { kind: discount.kind, value: discount.kind === 'amount' ? toPaise(discount.value) ?? 0 : num(discount.value) })
    const bill = computeBill(rows.map((r, i) => ({ unitPricePaise: toPaise(r.rate) ?? 0, qty: r.qty, gstRate: r.gstRate, discountPaise: q.lines[i]?.discountPaise ?? 0 })),
      { mode: pricing.mode, sellerStateCode: pricing.sellerState, placeOfSupply: pricing.placeOfSupply, charged: pricing.charged, roundOff: pricing.roundOff })
    return { q, bill }
  }, [rows, discount, pricing])

  const badRow = rows.findIndex((r) => toPaise(r.rate) === null || r.qty < 1 || num(r.discountPct) < 0 || num(r.discountPct) > 100)

  async function save() {
    if (badRow >= 0) { toast.error('Check the highlighted line', 'Rate must be a number, quantity at least 1, discount 0–100%.'); return }
    setBusy(true)
    try {
      await api(`/api/admin/${storeSlug}/orders/${orderId}/quote`, {
        method: 'PUT',
        body: {
          version, sellerNote: note || undefined,
          lines: rows.map((r) => ({ id: r.id, productId: r.productId, nodeId: r.nodeId, qty: r.qty, unitPricePaise: toPaise(r.rate)!, discountPct: num(r.discountPct) })),
          discount: discount.kind === 'none' ? { kind: 'none', value: 0 } : { kind: discount.kind, value: discount.kind === 'amount' ? toPaise(discount.value) ?? 0 : num(discount.value) },
        },
      })
      setDirty(false)
      toast.success('Order saved', 'The buyer sees the new prices now. Share it with them.')
      setShareOpen(true)
      router.refresh()
    } catch (e) {
      if (e instanceof ApiClientError && e.code === 'STALE') setStale(true)
      toast.error('Not saved', errorText(e))
    } finally { setBusy(false) }
  }

  function addFound(f: Found) {
    const i = rows.findIndex((r) => r.productId === f.productId && r.nodeId === f.nodeId)
    if (i >= 0) edit(i, { qty: rows[i].qty + 1 })
    else { setRows((r) => [...r, { productId: f.productId, nodeId: f.nodeId, title: f.title, variant: f.label, sku: f.sku, image: f.image, qty: 1, rate: paiseToInput(f.pricePaise), listPricePaise: f.pricePaise, discountPct: '0', gstRate: f.gstRate, stock: f.stock }]); setDirty(true) }
    toast.info(`${f.title}${f.label ? ` · ${f.label}` : ''} added`, 'Set its rate and discount, then save.')
  }

  const t = calc.bill
  const wa = buyer.mobile ? `https://wa.me/${buyer.mobile.replace(/\D/g, '')}?text=${encodeURIComponent(`Hello ${buyer.name || ''}, your order ${orderNo} is ready with our prices: ${formatINR(t.totalPaise)}. Please check and confirm:\n${quoteUrl}`)}` : null

  return (
    <div className="space-y-6 pb-24">
      {stale && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <span className="flex items-center gap-2"><AlertTriangle className="size-4" /> The buyer changed this order while you were editing. Reload to see their changes (your unsaved edits will be lost).</span>
          <Button size="sm" variant="outline" icon={<RotateCcw className="size-4" />} onClick={() => { setDirty(false); window.location.reload() }}>Reload</Button>
        </div>
      )}
      <Card>
        <CardHeader title={`Products (${rows.length})`} description="Change the quantity, rate or % off of any line. The buyer can only change quantities." action={<ProductSearch storeSlug={storeSlug} onPick={addFound} />} />
        <div className="hidden grid-cols-[minmax(0,1fr)_132px_120px_88px_110px_36px] gap-3 border-b border-zinc-100 bg-zinc-50/60 px-5 py-2 text-[11px] font-semibold uppercase tracking-wide text-zinc-500 lg:grid">
          <span>Product</span><span>Qty</span><span>Rate (₹)</span><span>Off %</span><span className="text-right">Amount</span><span />
        </div>
        <ul className="divide-y divide-zinc-100">
          {rows.map((r, i) => {
            const line = calc.q.lines[i]
            const short = r.stock !== null && r.stock < r.qty
            const rateBad = toPaise(r.rate) === null
            return (
              <li key={r.id ?? `${r.productId}:${r.nodeId}`} className="grid grid-cols-[56px_minmax(0,1fr)] gap-x-3 gap-y-3 px-5 py-4 lg:grid-cols-[minmax(0,1fr)_132px_120px_88px_110px_36px] lg:items-center">
                <div className="col-span-2 flex min-w-0 items-center gap-3 lg:col-span-1">
                  <span className="size-14 shrink-0 overflow-hidden rounded-lg bg-zinc-100 ring-1 ring-zinc-200">{r.image ? <img src={r.image} alt="" className="size-full object-cover" /> : <ImageOff className="m-auto mt-4 size-5 text-zinc-400" />}</span>
                  <div className="min-w-0">
                    <p className="text-sm font-medium leading-snug text-zinc-900">{r.title}</p>
                    <p className="truncate text-xs text-zinc-500">{r.variant ? `${r.variant} · ` : ''}<span className="font-mono">{r.sku}</span></p>
                    <p className="mt-0.5 flex flex-wrap gap-x-2 text-xs">
                      <span className={short ? 'font-medium text-amber-700' : 'text-zinc-400'}>{r.stock === null ? 'Stock not tracked' : short ? `Only ${Math.max(0, r.stock)} in stock` : `${r.stock} in stock`}</span>
                      {r.listPricePaise !== null && toPaise(r.rate) !== r.listPricePaise && <span className="whitespace-nowrap text-indigo-600">catalog price {formatINR(r.listPricePaise, { decimals: false })}</span>}
                    </p>
                  </div>
                </div>
                <div className="col-span-2 grid grid-cols-[132px_1fr_1fr] gap-3 lg:contents">
                  <div className="flex h-9 items-center rounded-lg border border-zinc-200 bg-white">
                    <button type="button" className="grid h-full w-9 place-items-center text-zinc-500 hover:text-zinc-900 disabled:opacity-30" onClick={() => edit(i, { qty: Math.max(1, r.qty - 1) })} disabled={r.qty <= 1} aria-label="Less"><Minus className="size-3.5" /></button>
                    <input value={r.qty} inputMode="numeric" aria-label="Quantity" onChange={(e) => edit(i, { qty: Math.max(1, Math.min(100000, Math.trunc(Number(e.target.value.replace(/\D/g, '')) || 1))) })} className="w-full min-w-0 bg-transparent text-center text-sm font-semibold tabular-nums outline-none" />
                    <button type="button" className="grid h-full w-9 place-items-center text-zinc-500 hover:text-zinc-900" onClick={() => edit(i, { qty: r.qty + 1 })} aria-label="More"><Plus className="size-3.5" /></button>
                  </div>
                  <input value={r.rate} inputMode="decimal" aria-label="Rate" onChange={(e) => edit(i, { rate: e.target.value })}
                    className={cn('h-9 w-full rounded-lg border px-2.5 text-right text-sm tabular-nums outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10', rateBad ? 'border-rose-400' : 'border-zinc-200')} />
                  <div className="relative">
                    <input value={r.discountPct} inputMode="decimal" aria-label="Discount %" onChange={(e) => edit(i, { discountPct: e.target.value })}
                      className={cn('h-9 w-full rounded-lg border pl-2.5 pr-6 text-right text-sm tabular-nums outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10', num(r.discountPct) > 100 || num(r.discountPct) < 0 ? 'border-rose-400' : 'border-zinc-200')} />
                    <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-xs text-zinc-400">%</span>
                  </div>
                </div>
                <div className="col-span-2 flex items-center justify-between lg:contents">
                  <div className="text-right lg:block">
                    <p className="text-sm font-semibold tabular-nums text-zinc-900">{formatINR(calc.bill.lines[i]?.totalPaise ?? 0)}</p>
                    {(line?.discountPaise ?? 0) > 0 && <p className="text-[11px] tabular-nums text-emerald-700">−{formatINR(line.discountPaise)}</p>}
                  </div>
                  <button type="button" onClick={() => removeRow(i)} className="grid size-9 place-items-center rounded-lg text-zinc-400 hover:bg-rose-50 hover:text-rose-600" aria-label={`Remove ${r.title}`}><Trash2 className="size-4" /></button>
                </div>
              </li>
            )
          })}
        </ul>
        {!rows.length && <p className="px-5 py-8 text-center text-sm text-zinc-500">No products. Add one above, or cancel the order.</p>}
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="p-5">
          <p className="text-sm font-semibold text-zinc-900">Discount on the whole order</p>
          <p className="mt-0.5 text-xs text-zinc-500">Spread over every product’s selling price, in proportion to its value.</p>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <div className="flex rounded-lg bg-zinc-100 p-0.5 text-sm font-medium">
              {(['none', 'pct', 'amount'] as const).map((k) => (
                <button key={k} type="button" onClick={() => { setDiscount({ kind: k, value: k === discount.kind ? discount.value : '' }); setDirty(true) }}
                  className={cn('rounded-md px-3 py-1.5', discount.kind === k ? 'bg-white shadow-sm' : 'text-zinc-500')}>{k === 'none' ? 'None' : k === 'pct' ? '%' : '₹'}</button>
              ))}
            </div>
            {discount.kind !== 'none' && (
              <div className="relative w-36">
                {discount.kind === 'amount' && <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-sm text-zinc-400">₹</span>}
                <input autoFocus value={discount.value} inputMode="decimal" onChange={(e) => { setDiscount({ ...discount, value: e.target.value }); setDirty(true) }} aria-label="Order discount"
                  className={cn('h-9 w-full rounded-lg border border-zinc-200 text-right text-sm tabular-nums outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10', discount.kind === 'amount' ? 'pl-6 pr-2.5' : 'pl-2.5 pr-6')} />
                {discount.kind === 'pct' && <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-xs text-zinc-400">%</span>}
              </div>
            )}
          </div>
          <label className="mt-5 block">
            <span className="text-sm font-semibold text-zinc-900">Note to the buyer</span>
            <textarea rows={3} maxLength={500} value={note} onChange={(e) => { setNote(e.target.value); setDirty(true) }} placeholder="e.g. Prices valid for 7 days. Dispatch in 2 days after you confirm."
              className="mt-1.5 w-full rounded-lg border border-zinc-200 px-3 py-2 text-sm outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10" />
          </label>
        </Card>
        <Card className="p-5 text-sm">
          <Row k="Items total" v={calc.q.itemsTotalPaise} />
          {calc.q.lineDiscountPaise > 0 && <Row k="Product discounts" v={-calc.q.lineDiscountPaise} green />}
          {calc.q.orderDiscountPaise > 0 && <Row k="Order discount" v={-calc.q.orderDiscountPaise} green />}
          <Row k={pricing.mode === 'inclusive' ? 'Value before GST' : 'Taxable value'} v={t.subtotalPaise} />
          {pricing.charged && (t.intraState ? <><Row k="CGST" v={t.cgstPaise} /><Row k="SGST" v={t.sgstPaise} /></> : <Row k="IGST" v={t.igstPaise} />)}
          {t.roundOffPaise !== 0 && <Row k="Round off" v={t.roundOffPaise} />}
          <div className="mt-2 flex justify-between border-t border-zinc-200 pt-3 text-base font-semibold"><span>Total</span><span className="tabular-nums">{formatINR(t.totalPaise)}</span></div>
          <p className="mt-2 text-xs text-zinc-500">GST here uses the buyer’s saved state (or yours). It is fixed when the buyer confirms with their address.</p>
        </Card>
      </div>

      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-zinc-200 bg-white/90 backdrop-blur lg:left-64">
        <div className="mx-auto flex max-w-[1400px] items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-8">
          <p className={cn('text-sm', dirty ? 'font-medium text-amber-700' : 'text-zinc-500')}>{dirty ? 'Unsaved changes' : 'Saved — the buyer sees these prices'}</p>
          <div className="flex gap-2">
            <Button variant="outline" icon={<Share2 className="size-4" />} onClick={() => setShareOpen(true)} disabled={dirty}>Share with buyer</Button>
            <Button loading={busy} icon={<Save className="size-4" />} onClick={save} disabled={!dirty || !rows.length || stale}>Save</Button>
          </div>
        </div>
      </div>

      <Modal open={shareOpen} onClose={() => setShareOpen(false)} title="Share with the buyer" description="They open the link, check your prices and confirm." size="sm">
        <div className="space-y-2.5">
          {wa && <a href={wa} target="_blank" rel="noopener" className="flex h-11 items-center justify-center gap-2 rounded-lg bg-[#25D366] font-medium text-white hover:brightness-95"><Share2 className="size-4" /> Send on WhatsApp to {buyer.mobile}</a>}
          <CopyLink url={quoteUrl} />
          <p className="break-all rounded-lg bg-zinc-50 px-3 py-2 text-xs text-zinc-500">{quoteUrl}</p>
        </div>
      </Modal>
    </div>
  )
}

function Row({ k, v, green }: { k: string; v: number; green?: boolean }) {
  return <div className={cn('flex justify-between py-1', green ? 'text-emerald-700' : 'text-zinc-600')}><span>{k}</span><span className="tabular-nums">{v < 0 ? `−${formatINR(-v)}` : formatINR(v)}</span></div>
}

export function CopyLink({ url, label = 'Copy link' }: { url: string; label?: string }) {
  const [done, setDone] = useState(false)
  return (
    <button type="button" onClick={async () => { await navigator.clipboard.writeText(url).catch(() => undefined); setDone(true); setTimeout(() => setDone(false), 2000) }}
      className="flex h-11 w-full items-center justify-center gap-2 rounded-lg border border-zinc-200 font-medium text-zinc-700 hover:bg-zinc-50">{done ? 'Copied' : label}</button>
  )
}

function ProductSearch({ storeSlug, onPick }: { storeSlug: string; onPick: (f: Found) => void }) {
  const [q, setQ] = useState('')
  const [items, setItems] = useState<Found[]>([])
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const ctl = new AbortController()
    setLoading(true)
    const t = setTimeout(() => {
      api<{ items: Found[] }>(`/api/admin/${storeSlug}/catalog?q=${encodeURIComponent(q)}`, { signal: ctl.signal })
        .then((r) => { setItems(r.items); setLoading(false) }).catch(() => undefined)
    }, 250)
    return () => { clearTimeout(t); ctl.abort() }
  }, [q, open, storeSlug])
  useEffect(() => {
    const close = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [])
  return (
    <div className="relative w-full sm:w-80" ref={box}>
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-zinc-400" />
      <input value={q} onChange={(e) => setQ(e.target.value)} onFocus={() => setOpen(true)} placeholder="Add a product — search title or SKU"
        className="h-9 w-full rounded-lg border border-zinc-200 bg-white pl-9 pr-3 text-sm outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10" />
      {open && (
        <ul className="absolute right-0 top-full z-20 mt-1.5 max-h-80 w-full overflow-y-auto rounded-xl border border-zinc-200 bg-white p-1 shadow-xl scrollbar-thin sm:w-96">
          {loading && !items.length && <li className="flex justify-center py-4"><Spinner className="text-zinc-400" /></li>}
          {!loading && !items.length && <li className="px-3 py-3 text-sm text-zinc-500">No live product found</li>}
          {items.map((f) => (
            <li key={`${f.productId}:${f.nodeId}`}>
              <button type="button" onClick={() => { onPick(f); setOpen(false); setQ('') }} className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-zinc-50">
                <span className="size-10 shrink-0 overflow-hidden rounded-md bg-zinc-100">{f.image && <img src={f.image} alt="" className="size-full object-cover" />}</span>
                <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium text-zinc-900">{f.title}</span><span className="block truncate text-xs text-zinc-500">{f.label ?? 'No options'} · {f.sku}</span></span>
                <span className="text-right text-xs"><span className="block font-semibold tabular-nums text-zinc-900">{formatINR(f.pricePaise, { decimals: false })}</span><span className="text-zinc-400">{f.stock === null ? '—' : `${f.stock} left`}</span></span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
