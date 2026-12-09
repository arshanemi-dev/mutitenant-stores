'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { CheckCircle2, ImageOff, Lock, ShieldCheck } from 'lucide-react'
import { ApiClientError, api, errorText, fieldErrors } from '@/lib/client/api'
import { cn } from '@/lib/shared/cn'
import { STATES, checkGstin, stateName } from '@/lib/shared/gstin'
import { formatINR } from '@/lib/shared/money'
import { useCart } from '@/components/store/Cart'
import { OtpLogin } from '@/components/store/OtpLogin'
import { Summary } from '@/components/store/Summary'
import { usePricedCart } from '@/components/store/usePricedCart'
import { Spinner } from '@/components/ui/Spinner'
import { useToast } from '@/components/ui/Toast'

type Addr = { address1: string; address2: string; city: string; stateCode: string; pincode: string }
const empty: Addr = { address1: '', address2: '', city: '', stateCode: '', pincode: '' }
const toAddr = (a: any): Addr => (a ? { address1: a.address1 ?? '', address2: a.address2 ?? '', city: a.city ?? '', stateCode: a.stateCode ?? '', pincode: a.pincode ?? '' } : empty)

export function CheckoutView({ customer, sellerState }: {
  customer: { mobile: string | null; email: string | null; name: string; companyName: string; gstin: string; billing: any; shipping: any } | null; sellerState: string
}) {
  const router = useRouter()
  const toast = useToast()
  const cart = useCart()
  const [buyer, setBuyer] = useState({ companyName: customer?.companyName ?? '', contactName: customer?.name ?? '', gstin: customer?.gstin ?? '', email: customer?.email ?? '' })
  const [billing, setBilling] = useState<Addr>(toAddr(customer?.billing))
  const [same, setSame] = useState(!customer?.shipping)
  const [shipping, setShipping] = useState<Addr>(toAddr(customer?.shipping))
  const [notes, setNotes] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [key] = useState(() => `${crypto.randomUUID()}${Date.now().toString(36)}`)
  const pos = (same ? billing.stateCode : shipping.stateCode) || sellerState
  const { data, loading, refresh } = usePricedCart(cart.lines, cart.ready, pos)
  const gst = buyer.gstin.length === 15 ? checkGstin(buyer.gstin) : null

  useEffect(() => { if (gst?.ok && !billing.stateCode) setBilling((b) => ({ ...b, stateCode: gst.stateCode })) }, [gst?.ok]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!cart.ready) return <div className="grid place-items-center py-32"><Spinner className="size-6 text-st-muted" /></div>
  if (!cart.lines.length) return (
    <div className="mx-auto max-w-md px-6 py-24 text-center"><h1 className="text-2xl font-bold">Your cart is empty</h1><Link href="/" className="mt-6 inline-block rounded-st bg-st-primary px-5 py-3 font-semibold text-st-on-primary">Browse products</Link></div>
  )

  async function place() {
    if (!data) return
    setBusy(true); setError(''); setErrors({})
    try {
      const r = await api<{ orderId: string; orderNo: string }>('/api/store/checkout', {
        body: {
          idempotencyKey: key, items: cart.lines.map((l) => ({ productId: l.productId, nodeId: l.nodeId, qty: l.qty })), notes, expectedTotalPaise: data.totals.totalPaise,
          buyer: { ...buyer, billing, shipping: same ? null : shipping },
        },
      })
      cart.clear()
      router.push(`/orders/${r.orderId}?placed=1`)
    } catch (e) {
      setErrors(fieldErrors(e)); setError(errorText(e))
      if (e instanceof ApiClientError && (e.code === 'PRICE_CHANGED' || e.code === 'CART_PROBLEM')) refresh()
      if (e instanceof ApiClientError && e.status === 401) router.refresh()
      toast.error('Order not placed', errorText(e))
      setBusy(false)
    }
  }

  const step = (n: number, title: string, done: boolean, children: React.ReactNode) => (
    <section className="rounded-st-lg border border-st-border bg-st-card p-5 sm:p-6">
      <h2 className="mb-5 flex items-center gap-3 text-lg font-bold">
        <span className={cn('grid size-7 place-items-center rounded-full text-sm', done ? 'bg-emerald-500 text-white' : 'bg-st-primary text-st-on-primary')}>{done ? <CheckCircle2 className="size-4" /> : n}</span>{title}
      </h2>
      {children}
    </section>
  )

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 sm:py-10">
      <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Checkout</h1>
      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_400px]">
        <div className="space-y-5">
          {step(1, customer ? `Logged in as ${customer.mobile ?? customer.email}` : 'Verify your mobile', !!customer,
            customer ? <p className="text-sm text-st-muted">Your bill and order updates go to this number.</p> : <div className="max-w-sm"><OtpLogin compact onDone={() => router.refresh()} /></div>)}
          {customer && step(2, 'Business details', false, (
            <div className="grid gap-4 sm:grid-cols-2">
              <F label="Company / shop name" required error={errors['buyer.companyName']}><input className={inputCls(errors['buyer.companyName'])} value={buyer.companyName} onChange={(e) => setBuyer({ ...buyer, companyName: e.target.value })} autoComplete="organization" /></F>
              <F label="Your name" required error={errors['buyer.contactName']}><input className={inputCls(errors['buyer.contactName'])} value={buyer.contactName} onChange={(e) => setBuyer({ ...buyer, contactName: e.target.value })} autoComplete="name" /></F>
              <F label="GSTIN" error={errors['buyer.gstin'] ?? (gst && !gst.ok ? gst.error : undefined)} hint={gst?.ok ? `Valid · ${stateName(gst.stateCode)}` : 'Optional — add it to claim GST input credit'} ok={!!gst?.ok}>
                <input className={cn(inputCls(errors['buyer.gstin'] ?? (gst && !gst.ok ? 'x' : undefined)), 'font-mono uppercase')} value={buyer.gstin} maxLength={15} onChange={(e) => setBuyer({ ...buyer, gstin: e.target.value.toUpperCase().replace(/[^0-9A-Z]/g, '') })} />
              </F>
              <F label="Email" error={errors['buyer.email']} hint="Optional"><input type="email" className={inputCls(errors['buyer.email'])} value={buyer.email} onChange={(e) => setBuyer({ ...buyer, email: e.target.value })} autoComplete="email" /></F>
            </div>
          ))}
          {customer && step(3, 'Billing address', false, (
            <>
              <AddressForm value={billing} onChange={setBilling} errors={errors} prefix="buyer.billing" />
              <label className="mt-5 flex cursor-pointer items-center gap-3 text-sm font-medium">
                <input type="checkbox" checked={same} onChange={(e) => setSame(e.target.checked)} className="size-4 accent-[var(--st-primary)]" /> Ship to the same address
              </label>
            </>
          ))}
          {customer && !same && step(4, 'Shipping address', false, <AddressForm value={shipping} onChange={setShipping} errors={errors} prefix="buyer.shipping" />)}
          {customer && (
            <section className="rounded-st-lg border border-st-border bg-st-card p-5 sm:p-6">
              <F label="Note for the seller" hint="Optional — transport, packing or delivery instructions"><textarea rows={3} className={cn(inputCls(), 'h-auto py-3')} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} /></F>
            </section>
          )}
        </div>
        <aside className="h-fit space-y-4 rounded-st-lg border border-st-border bg-st-card p-5 lg:sticky lg:top-24">
          <h2 className="font-bold">Your order</h2>
          <ul className="max-h-72 space-y-3 overflow-y-auto pr-1 no-scrollbar">
            {cart.lines.map((l) => {
              const p = data?.lines.find((x) => x.productId === l.productId && x.nodeId === l.nodeId)
              return (
                <li key={`${l.productId}:${l.nodeId}`} className="flex gap-3">
                  <span className="relative size-14 shrink-0 overflow-hidden rounded-st bg-st-surface">{l.image ? <img src={l.image} alt="" className="size-full object-cover" /> : <ImageOff className="m-auto mt-4 size-5 text-st-muted" />}<span className="absolute right-0 top-0 rounded-bl-st bg-st-text px-1.5 text-[11px] font-bold text-st-bg">{l.qty}</span></span>
                  <span className="min-w-0 flex-1 text-sm"><span className="line-clamp-1 font-medium">{l.title}</span><span className="text-st-muted">{l.variant}</span>{p?.problem && <span className="block text-xs font-medium text-rose-600">{p.problem}</span>}</span>
                  <span className="text-sm font-semibold tabular-nums">{formatINR((p?.unitPricePaise ?? l.pricePaise) * l.qty)}</span>
                </li>
              )
            })}
          </ul>
          <div className="border-t border-st-border pt-4">{data ? <Summary data={data} note={data.gstCharged ? `Place of supply: ${stateName(pos)}${data.totals.intraState ? ' (same state: CGST + SGST)' : ' (other state: IGST)'}` : undefined} /> : loading && <div className="grid place-items-center py-6"><Spinner className="text-st-muted" /></div>}</div>
          {error && <p className="rounded-st bg-rose-500/10 px-3 py-2 text-sm font-medium text-rose-600" role="alert">{error}</p>}
          <button onClick={place} disabled={!customer || !data || busy || loading || data.lines.some((l) => l.problem)}
            className="flex h-12 w-full items-center justify-center gap-2 rounded-st bg-st-primary font-semibold text-st-on-primary shadow-lg shadow-st-primary/25 transition hover:brightness-110 disabled:opacity-50">
            {busy ? <Spinner /> : <Lock className="size-4" />} Place order{data ? ` · ${formatINR(data.totals.totalPaise)}` : ''}
          </button>
          <p className="flex items-start gap-2 text-xs text-st-muted"><ShieldCheck className="mt-0.5 size-4 shrink-0" /> No online payment now. Your GST bill is made at once and sent to the seller on WhatsApp. Pay as agreed with the seller.</p>
        </aside>
      </div>
    </div>
  )
}

const inputCls = (error?: string) => cn('h-11 w-full rounded-st border bg-st-bg px-3.5 text-[15px] outline-none transition focus:border-st-primary focus:ring-4 focus:ring-st-primary/15', error ? 'border-rose-500' : 'border-st-border')

function F({ label, required, error, hint, ok, children, className }: { label: string; required?: boolean; error?: string; hint?: string; ok?: boolean; children: React.ReactNode; className?: string }) {
  return (
    <label className={cn('block', className)}>
      <span className="mb-1.5 block text-sm font-medium">{label}{required && <span className="text-rose-500"> *</span>}</span>
      {children}
      {error ? <span className="mt-1 block text-xs font-medium text-rose-600">{error}</span> : hint ? <span className={cn('mt-1 block text-xs', ok ? 'font-medium text-emerald-600' : 'text-st-muted')}>{hint}</span> : null}
    </label>
  )
}

function AddressForm({ value, onChange, errors, prefix }: { value: Addr; onChange: (a: Addr) => void; errors: Record<string, string>; prefix: string }) {
  const e = (k: string) => errors[`${prefix}.${k}`]
  const set = (k: keyof Addr, v: string) => onChange({ ...value, [k]: v })
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <F label="Address line 1" required error={e('address1')} className="sm:col-span-2"><input className={inputCls(e('address1'))} value={value.address1} onChange={(x) => set('address1', x.target.value)} autoComplete="address-line1" placeholder="Shop / building, street" /></F>
      <F label="Address line 2" error={e('address2')} className="sm:col-span-2"><input className={inputCls(e('address2'))} value={value.address2} onChange={(x) => set('address2', x.target.value)} autoComplete="address-line2" placeholder="Area, landmark" /></F>
      <F label="City" required error={e('city')}><input className={inputCls(e('city'))} value={value.city} onChange={(x) => set('city', x.target.value)} autoComplete="address-level2" /></F>
      <F label="Pincode" required error={e('pincode')}><input className={inputCls(e('pincode'))} value={value.pincode} inputMode="numeric" onChange={(x) => set('pincode', x.target.value.replace(/\D/g, '').slice(0, 6))} autoComplete="postal-code" /></F>
      <F label="State" required error={e('stateCode')} className="sm:col-span-2">
        <select className={inputCls(e('stateCode'))} value={value.stateCode} onChange={(x) => set('stateCode', x.target.value)} autoComplete="address-level1">
          <option value="">Pick a state</option>
          {STATES.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
        </select>
      </F>
    </div>
  )
}
