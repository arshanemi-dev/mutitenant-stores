'use client'

import { cn } from '@/lib/shared/cn'
import { STATES, checkGstin, stateName } from '@/lib/shared/gstin'

export type Addr = { address1: string; address2: string; city: string; stateCode: string; pincode: string }
export type BuyerDetails = { companyName: string; contactName: string; gstin: string; email: string; billing: Addr; sameAsBilling: boolean; shipping: Addr }
export const emptyAddr: Addr = { address1: '', address2: '', city: '', stateCode: '', pincode: '' }
export const toAddr = (a: any): Addr => (a ? { address1: a.address1 ?? '', address2: a.address2 ?? '', city: a.city ?? '', stateCode: a.stateCode ?? '', pincode: a.pincode ?? '' } : emptyAddr)
const addrDone = (a: Addr) => !!(a.address1.trim() && a.city.trim() && a.stateCode && /^[1-9]\d{5}$/.test(a.pincode))
/** True when "Confirm" can go ahead without asking anything. */
export const detailsComplete = (b: BuyerDetails) => !!(b.companyName.trim().length >= 2 && b.contactName.trim().length >= 2 && addrDone(b.billing) && (b.sameAsBilling || addrDone(b.shipping)) && (!b.gstin || b.gstin.length === 15))
export const buyerPayload = (b: BuyerDetails) => ({ companyName: b.companyName, contactName: b.contactName, gstin: b.gstin, email: b.email, billing: b.billing, shipping: b.sameAsBilling ? null : b.shipping })
export const addrLine = (a: Addr) => [a.address1, a.address2, `${a.city} ${a.pincode}`, stateName(a.stateCode)].filter(Boolean).join(', ')

export const storeInput = (error?: string) => cn('h-11 w-full rounded-st border bg-st-bg px-3.5 text-[15px] outline-none transition focus:border-st-primary focus:ring-4 focus:ring-st-primary/15', error ? 'border-rose-500' : 'border-st-border')

export function F({ label, required, error, hint, ok, children, className }: { label: string; required?: boolean; error?: string; hint?: string; ok?: boolean; children: React.ReactNode; className?: string }) {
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
      <F label="Address line 1" required error={e('address1')} className="sm:col-span-2"><input className={storeInput(e('address1'))} value={value.address1} onChange={(x) => set('address1', x.target.value)} autoComplete="address-line1" placeholder="Shop / building, street" /></F>
      <F label="Address line 2" error={e('address2')} className="sm:col-span-2"><input className={storeInput(e('address2'))} value={value.address2} onChange={(x) => set('address2', x.target.value)} autoComplete="address-line2" placeholder="Area, landmark" /></F>
      <F label="City" required error={e('city')}><input className={storeInput(e('city'))} value={value.city} onChange={(x) => set('city', x.target.value)} autoComplete="address-level2" /></F>
      <F label="Pincode" required error={e('pincode')}><input className={storeInput(e('pincode'))} value={value.pincode} inputMode="numeric" onChange={(x) => set('pincode', x.target.value.replace(/\D/g, '').slice(0, 6))} autoComplete="postal-code" /></F>
      <F label="State" required error={e('stateCode')} className="sm:col-span-2">
        <select className={storeInput(e('stateCode'))} value={value.stateCode} onChange={(x) => set('stateCode', x.target.value)} autoComplete="address-level1">
          <option value="">Pick a state</option>
          {STATES.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
        </select>
      </F>
    </div>
  )
}

/** Company, GSTIN and addresses — asked once, remembered for next time. */
export function BuyerDetailsForm({ value, onChange, errors }: { value: BuyerDetails; onChange: (v: BuyerDetails) => void; errors: Record<string, string> }) {
  const gst = value.gstin.length === 15 ? checkGstin(value.gstin) : null
  const e = (k: string) => errors[`buyer.${k}`]
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2">
        <F label="Company / shop name" required error={e('companyName')}><input className={storeInput(e('companyName'))} value={value.companyName} onChange={(x) => onChange({ ...value, companyName: x.target.value })} autoComplete="organization" autoFocus /></F>
        <F label="Your name" required error={e('contactName')}><input className={storeInput(e('contactName'))} value={value.contactName} onChange={(x) => onChange({ ...value, contactName: x.target.value })} autoComplete="name" /></F>
        <F label="GSTIN" error={e('gstin') ?? (gst && !gst.ok ? gst.error : undefined)} hint={gst?.ok ? `Valid · ${stateName(gst.stateCode)}` : 'Optional — for GST input credit'} ok={!!gst?.ok}>
          <input className={cn(storeInput(e('gstin') ?? (gst && !gst.ok ? 'x' : undefined)), 'font-mono uppercase')} value={value.gstin} maxLength={15}
            onChange={(x) => {
              const g = x.target.value.toUpperCase().replace(/[^0-9A-Z]/g, '')
              const c = g.length === 15 ? checkGstin(g) : null
              onChange({ ...value, gstin: g, billing: c?.ok && !value.billing.stateCode ? { ...value.billing, stateCode: c.stateCode } : value.billing })
            }} />
        </F>
        <F label="Email" error={e('email')} hint="Optional"><input type="email" className={storeInput(e('email'))} value={value.email} onChange={(x) => onChange({ ...value, email: x.target.value })} autoComplete="email" /></F>
      </div>
      <div>
        <p className="mb-3 text-sm font-semibold">Billing address</p>
        <AddressForm value={value.billing} onChange={(billing) => onChange({ ...value, billing })} errors={errors} prefix="buyer.billing" />
        <label className="mt-4 flex cursor-pointer items-center gap-3 text-sm font-medium">
          <input type="checkbox" checked={value.sameAsBilling} onChange={(x) => onChange({ ...value, sameAsBilling: x.target.checked })} className="size-4 accent-[var(--st-primary)]" /> Ship to the same address
        </label>
      </div>
      {!value.sameAsBilling && (
        <div>
          <p className="mb-3 text-sm font-semibold">Shipping address</p>
          <AddressForm value={value.shipping} onChange={(shipping) => onChange({ ...value, shipping })} errors={errors} prefix="buyer.shipping" />
        </div>
      )}
    </div>
  )
}
