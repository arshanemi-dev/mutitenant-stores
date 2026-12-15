'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowUpDown, IndianRupee, RefreshCw } from 'lucide-react'
import { api, errorText } from '@/lib/client/api'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { Input, Select } from '@/components/ui/Field'
import { Switch } from '@/components/ui/Switch'
import { useToast } from '@/components/ui/Toast'
import { formatINR, paiseToInput, toPaise } from '@/lib/shared/money'

type PlanOpt = { id: string; name: string; maxProducts: number; pricePaise: number }

function useAction(storeId: string) {
  const router = useRouter()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const run = async (payload: Record<string, unknown>, done: string, after?: (r: any) => void) => {
    setBusy(true)
    try {
      const r = await api(`/api/master/stores/${storeId}`, { method: 'PATCH', body: payload })
      toast.success(done); after?.(r); router.refresh(); return true
    } catch (e) { toast.error('Could not save', errorText(e)); return false } finally { setBusy(false) }
  }
  return { busy, run, toast }
}

const MODES = [['upi', 'UPI'], ['bank', 'Bank transfer'], ['cash', 'Cash'], ['cheque', 'Cheque'], ['razorpay', 'Razorpay'], ['other', 'Other']]

/** compact: only a small Renew / Activate button (stores list); currentPlanId: pre-selected in the dialog. */
export function SubscriptionActions({ storeId, plans, hasRunning, scheduled, compact = false, currentPlanId }: { storeId: string; plans: PlanOpt[]; hasRunning: boolean; scheduled: boolean; compact?: boolean; currentPlanId?: string | null }) {
  const { busy, run, toast } = useAction(storeId)
  const [open, setOpen] = useState<'renew' | 'change' | null>(null)
  const [planId, setPlanId] = useState(plans.find((p) => p.id === currentPlanId)?.id ?? plans[0]?.id ?? '')
  const [discount, setDiscount] = useState('')
  const [paid, setPaid] = useState(true)
  const [mode, setMode] = useState('upi')
  const [ref, setRef] = useState('')
  const plan = plans.find((p) => p.id === planId)
  const submit = async () => {
    const discountPaise = discount ? toPaise(discount) ?? 0 : 0
    const ok = open === 'renew'
      ? await run({ action: 'renew', planId, discountPaise, paid: paid ? { mode, reference: ref || undefined } : undefined }, hasRunning ? 'Renewal scheduled after the current period' : 'Plan started')
      : await run({ action: 'change_plan', planId, discountPaise }, 'Plan changed', (r) => r?.archived && toast.info(`${r.archived} products were archived to fit the new limit`))
    if (ok) setOpen(null)
  }
  return (
    <>
      {compact ? (
        scheduled ? <span className="text-xs text-sky-700">Renewal scheduled</span>
          : <Button size="xs" variant={hasRunning ? 'outline' : 'primary'} icon={<RefreshCw className="size-3.5" />} onClick={() => setOpen('renew')}>{hasRunning ? 'Renew' : 'Activate'}</Button>
      ) : <>
        <Button variant="outline" icon={<ArrowUpDown className="size-4" />} onClick={() => setOpen('change')}>Change plan now</Button>
        <Button icon={<RefreshCw className="size-4" />} onClick={() => setOpen('renew')} disabled={scheduled} title={scheduled ? 'A renewal is already scheduled' : undefined}>Renew</Button>
      </>}
      <Modal open={!!open} onClose={() => setOpen(null)} title={open === 'renew' ? (hasRunning ? 'Renew plan' : 'Activate plan') : 'Change plan now'}
        description={open === 'renew' ? (hasRunning ? 'The new period starts the day after the current one ends.' : 'The new period starts today and the store opens again.') : 'The new period starts today. If the new limit is smaller, extra products are archived (not deleted).'}
        footer={<><Button variant="outline" onClick={() => setOpen(null)}>Cancel</Button><Button loading={busy} onClick={submit}>{open === 'renew' ? (hasRunning ? 'Renew' : 'Activate') : 'Change plan'}</Button></>}>
        <div className="space-y-4">
          <Select label="Plan" value={planId} onChange={(e) => setPlanId(e.target.value)}>
            {plans.map((p) => <option key={p.id} value={p.id}>{p.name} — {formatINR(p.pricePaise, { decimals: false })} · {p.maxProducts} products</option>)}
          </Select>
          <Input label="Discount" prefix="₹" inputMode="decimal" value={discount} onChange={(e) => setDiscount(e.target.value)} hint={plan ? `To pay: ${formatINR(Math.max(0, plan.pricePaise - (toPaise(discount || '0') ?? 0)))}` : undefined} />
          {open === 'renew' && (
            <>
              <Switch checked={paid} onChange={setPaid} label="Payment received now" description="Records the payment against this renewal." />
              {paid && <div className="grid gap-4 sm:grid-cols-2">
                <Select label="Paid by" value={mode} onChange={(e) => setMode(e.target.value)}>{MODES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
                <Input label="Reference" value={ref} onChange={(e) => setRef(e.target.value)} placeholder="UTR / cheque no." />
              </div>}
            </>
          )}
        </div>
      </Modal>
    </>
  )
}

export function PaymentActions({ storeId, subs }: { storeId: string; subs: Array<{ id: string; label: string; duePaise: number }> }) {
  const { busy, run } = useAction(storeId)
  const [open, setOpen] = useState(false)
  const first = subs.find((s) => s.duePaise > 0) ?? subs[0]
  const [subId, setSubId] = useState(first?.id ?? '')
  const [amount, setAmount] = useState(first ? paiseToInput(Math.max(0, first.duePaise)) : '')
  const [mode, setMode] = useState('upi')
  const [ref, setRef] = useState('')
  const [date, setDate] = useState(new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10))
  return (
    <>
      <Button size="sm" variant="outline" icon={<IndianRupee className="size-4" />} onClick={() => setOpen(true)}>Record payment</Button>
      <Modal open={open} onClose={() => setOpen(false)} title="Record a plan payment"
        footer={<><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button loading={busy} onClick={async () => {
          const amountPaise = toPaise(amount)
          if (!amountPaise) return
          if (await run({ action: 'payment', subscriptionId: subId, amountPaise, mode, reference: ref || undefined, receivedOn: date }, 'Payment recorded')) setOpen(false)
        }}>Save payment</Button></>}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Select label="For" value={subId} onChange={(e) => { setSubId(e.target.value); const s = subs.find((x) => x.id === e.target.value); if (s) setAmount(paiseToInput(Math.max(0, s.duePaise))) }} fieldClassName="sm:col-span-2">
            {subs.map((s) => <option key={s.id} value={s.id}>{s.label}{s.duePaise > 0 ? ` — ${formatINR(s.duePaise)} due` : ' — paid'}</option>)}
          </Select>
          <Input label="Amount" prefix="₹" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} required />
          <Input label="Received on" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          <Select label="Paid by" value={mode} onChange={(e) => setMode(e.target.value)}>{MODES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
          <Input label="Reference" value={ref} onChange={(e) => setRef(e.target.value)} placeholder="UTR / cheque no." />
        </div>
      </Modal>
    </>
  )
}

export function StorageSettings({ storeId, mode: savedMode, quotaGb, extra, productLimit, planLimit, used, suspended, r2Ready, r2Folder }: { storeId: string; mode: 'supabase' | 'r2' | 'own_supabase'; quotaGb: number; extra: number; productLimit: number | null; planLimit: number; used: number; suspended: boolean; r2Ready: boolean; r2Folder: string }) {
  const ownSupabase = savedMode === 'own_supabase'
  const mode = ownSupabase ? 'supabase' : savedMode
  const { busy, run, toast } = useAction(storeId)
  const [m, setM] = useState(mode)
  const [q, setQ] = useState(String(Math.round(quotaGb * 100) / 100))
  const [x, setX] = useState(String(extra))
  const [exact, setExact] = useState(productLimit ? String(productLimit) : '')
  const exactN = exact.trim() ? Math.max(1, Math.trunc(Number(exact) || 0)) : null
  const willHave = exactN ?? planLimit + (Number(x) || 0)
  const limits = { extraProductSlots: Number(x) || 0, productLimit: exactN }
  const afterSave = (r: any) => r?.archived && toast.info(`${r.archived} products were archived to fit the new limit`)
  return (
    <div className="space-y-4">
      {ownSupabase ? <p className="rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-800">Photos are in the <b>seller’s own Supabase</b> (1 GB). Change it in the box below.</p> : <Select label="Storage" value={m} onChange={(e) => { const v = e.target.value as typeof m; setM(v); if (v === 'supabase') setQ('1') }}>
        <option value="supabase">Own storage (1 GB hard limit)</option>
        <option value="r2" disabled={!r2Ready && mode !== 'r2'}>Platform Cloudflare R2 (paid){r2Ready ? '' : ' — not set up on the server'}</option>
      </Select>}
      {!ownSupabase && m === 'r2' && (
        <p className="rounded-lg bg-zinc-50 px-3 py-2 text-xs text-zinc-600">
          New photos and the logo go to <span className="break-all font-mono text-zinc-800">{r2Folder}</span>
          {m !== mode && <><br />Photos already saved stay where they are.</>}
          {!r2Ready && <><br /><b className="text-rose-600">R2 keys are missing on the server, so uploads will fail.</b></>}
        </p>
      )}
      <div className="grid grid-cols-2 gap-3">
        <Input label="Limit" type="number" min={0.1} step={0.5} value={q} onChange={(e) => setQ(e.target.value)} suffix="GB" disabled={m === 'supabase' || ownSupabase} />
        <Input label="Extra products" type="number" min={0} value={x} onChange={(e) => setX(e.target.value)} hint="On top of the plan" disabled={exactN !== null} />
      </div>
      <Input label="Exact product limit" type="number" min={1} value={exact} onChange={(e) => setExact(e.target.value)} placeholder={`Follow the plan (${planLimit} + extra)`}
        hint={exactN !== null ? `This store can have ${exactN} products, whatever the plan. Clear it to follow the plan.` : `Empty = plan limit + extra = ${planLimit + (Number(x) || 0)} products.`} />
      {willHave < used && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">The store has {used} live products. Saving archives {used - willHave} of them (the least recently edited) to fit {willHave}.</p>}
      <Button full variant="outline" loading={busy} onClick={() => run(ownSupabase ? { action: 'settings', ...limits } : { action: 'settings', storageMode: m, storageQuotaGb: Number(q), ...limits }, 'Store settings saved', afterSave)}>Save</Button>
      <div className="border-t border-zinc-100 pt-4">
        <Switch checked={suspended} onChange={(v) => run({ action: 'settings', suspended: v }, v ? 'Store suspended' : 'Store un-suspended')} label="Suspend store" description="Closes the storefront at once, whatever the plan." />
      </div>
    </div>
  )
}

export function RequestActions({ storeId, requestId, voidPaymentId }: { storeId: string; requestId?: string; voidPaymentId?: string }) {
  const { busy, run } = useAction(storeId)
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  if (voidPaymentId) return (
    <>
      <button className="text-xs font-medium text-zinc-500 hover:text-rose-600" onClick={() => setOpen(true)}>Void</button>
      <Modal open={open} onClose={() => setOpen(false)} title="Void this payment?" size="sm"
        footer={<><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button variant="danger" loading={busy} disabled={reason.trim().length < 3} onClick={async () => { if (await run({ action: 'void_payment', paymentId: voidPaymentId, reason }, 'Payment voided')) setOpen(false) }}>Void payment</Button></>}>
        <Input label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Entered twice" autoFocus />
      </Modal>
    </>
  )
  return (
    <div className="flex gap-1.5">
      <Button size="xs" variant="outline" loading={busy} onClick={() => run({ action: 'close_request', requestId, status: 'done' }, 'Marked done')}>Done</Button>
      <Button size="xs" variant="ghost" onClick={() => run({ action: 'close_request', requestId, status: 'rejected' }, 'Request closed')}>Reject</Button>
    </div>
  )
}
