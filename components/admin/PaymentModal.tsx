'use client'

import { useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { IndianRupee } from 'lucide-react'
import { api, errorText, fieldErrors } from '@/lib/client/api'
import { formatINR, paiseToInput, toPaise } from '@/lib/shared/money'
import { formatDate } from '@/lib/shared/text'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { Input, Select } from '@/components/ui/Field'
import { useToast } from '@/components/ui/Toast'
import { cn } from '@/lib/shared/cn'

type Bill = { orderId: string; orderNo: string; placedAt: string; totalPaise: number; openPaise: number }
export type CustomerOpt = { id: string; label: string; balancePaise?: number }

/** Record money received. Goes to the oldest bills first, or to the bills you tick. */
export function PaymentButton({ storeSlug, customers, fixedCustomerId, size = 'md', variant = 'primary' }: {
  storeSlug: string; customers?: CustomerOpt[]; fixedCustomerId?: string; size?: 'sm' | 'md'; variant?: 'primary' | 'outline'
}) {
  const router = useRouter()
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [customerId, setCustomerId] = useState(fixedCustomerId ?? '')
  const [query, setQuery] = useState('')
  const [bills, setBills] = useState<Bill[] | null>(null)
  const [balance, setBalance] = useState(0)
  const [amount, setAmount] = useState('')
  const [date, setDate] = useState(() => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10))
  const [mode, setMode] = useState('upi')
  const [ref, setRef] = useState('')
  const [note, setNote] = useState('')
  const [manual, setManual] = useState(false)
  const [picked, setPicked] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open || !customerId) { setBills(null); return }
    let live = true
    api<{ balancePaise: number; open: Bill[] }>(`/api/admin/${storeSlug}/customers/${customerId}`).then((r) => {
      if (!live) return
      setBills(r.open); setBalance(r.balancePaise)
      setAmount((a) => a || (r.balancePaise > 0 ? paiseToInput(r.balancePaise) : ''))
    }).catch(() => live && setBills([]))
    return () => { live = false }
  }, [open, customerId, storeSlug])

  const amountPaise = toPaise(amount) ?? 0
  const split = useMemo(() => Object.entries(picked).map(([orderId, v]) => ({ orderId, amountPaise: toPaise(v) ?? 0 })).filter((a) => a.amountPaise > 0), [picked])
  const splitSum = split.reduce((s, a) => s + a.amountPaise, 0)
  const list = (customers ?? []).filter((c) => !query || c.label.toLowerCase().includes(query.toLowerCase())).slice(0, 50)

  async function save() {
    setBusy(true); setError(''); setErrors({})
    try {
      await api(`/api/admin/${storeSlug}/payments`, { body: { customerId, amountPaise, mode, reference: ref, receivedOn: date, note, allocations: manual ? split : undefined } })
      toast.success('Payment recorded', `${formatINR(amountPaise)} received`)
      setOpen(false); setAmount(''); setRef(''); setNote(''); setPicked({}); setManual(false)
      if (!fixedCustomerId) setCustomerId('')
      router.refresh()
    } catch (e) { setError(errorText(e)); setErrors(fieldErrors(e)) } finally { setBusy(false) }
  }

  return (
    <>
      <Button size={size} variant={variant} icon={<IndianRupee className="size-4" />} onClick={() => setOpen(true)}>Record payment</Button>
      <Modal open={open} onClose={() => setOpen(false)} title="Record payment" description="Money received from a customer. Nothing is ever deleted — a wrong entry can be voided." size="lg"
        footer={<><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button loading={busy} disabled={!customerId || amountPaise <= 0 || (manual && splitSum > amountPaise)} onClick={save}>Save {amountPaise > 0 ? formatINR(amountPaise) : 'payment'}</Button></>}>
        <div className="space-y-5">
          {!fixedCustomerId && (
            <div>
              <Input label="Customer" value={query} onChange={(e) => { setQuery(e.target.value); setCustomerId('') }} placeholder="Search name, company or mobile" error={errors.customerId} />
              {!customerId && (
                <ul className="mt-2 max-h-48 overflow-y-auto rounded-lg border border-zinc-200 scrollbar-thin">
                  {list.length === 0 && <li className="px-3 py-2 text-sm text-zinc-500">No customer found</li>}
                  {list.map((c) => (
                    <li key={c.id}><button type="button" onClick={() => { setCustomerId(c.id); setQuery(c.label); setAmount('') }} className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-zinc-50">
                      <span>{c.label}</span>{c.balancePaise ? <span className={cn('tabular-nums', c.balancePaise > 0 ? 'text-rose-600' : 'text-emerald-600')}>{formatINR(Math.abs(c.balancePaise))} {c.balancePaise > 0 ? 'due' : 'advance'}</span> : null}
                    </button></li>
                  ))}
                </ul>
              )}
            </div>
          )}
          {customerId && (
            <>
              {bills && <p className="rounded-lg bg-zinc-50 px-3 py-2 text-sm">Balance: <b className={balance > 0 ? 'text-rose-600' : 'text-emerald-700'}>{formatINR(Math.abs(balance))} {balance > 0 ? 'due' : balance < 0 ? 'advance' : ''}</b> · {bills.length} open bill{bills.length === 1 ? '' : 's'}</p>}
              <div className="grid gap-4 sm:grid-cols-2">
                <Input label="Amount" prefix="₹" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} error={errors.amountPaise} required autoFocus />
                <Input label="Received on" type="date" value={date} onChange={(e) => setDate(e.target.value)} error={errors.receivedOn} />
                <Select label="Mode" value={mode} onChange={(e) => setMode(e.target.value)}>
                  <option value="upi">UPI</option><option value="bank">Bank transfer</option><option value="cash">Cash</option><option value="cheque">Cheque</option><option value="other">Other</option>
                </Select>
                <Input label="Reference" value={ref} onChange={(e) => setRef(e.target.value)} placeholder="UTR / cheque no." />
                <Input label="Note" value={note} onChange={(e) => setNote(e.target.value)} fieldClassName="sm:col-span-2" />
              </div>
              {bills && bills.length > 0 && (
                <div className="rounded-xl border border-zinc-200">
                  <div className="flex items-center justify-between gap-3 border-b border-zinc-100 px-4 py-2.5">
                    <p className="text-sm font-medium">Apply to bills</p>
                    <div className="flex rounded-lg bg-zinc-100 p-0.5 text-xs font-medium">
                      <button type="button" onClick={() => setManual(false)} className={cn('rounded-md px-2.5 py-1', !manual && 'bg-white shadow-sm')}>Oldest first</button>
                      <button type="button" onClick={() => setManual(true)} className={cn('rounded-md px-2.5 py-1', manual && 'bg-white shadow-sm')}>Choose bills</button>
                    </div>
                  </div>
                  <ul className="max-h-56 divide-y divide-zinc-100 overflow-y-auto scrollbar-thin">
                    {bills.map((b) => (
                      <li key={b.orderId} className="flex items-center gap-3 px-4 py-2 text-sm">
                        <span className="flex-1"><b className="font-medium">{b.orderNo}</b> <span className="text-xs text-zinc-500">· {formatDate(b.placedAt)}</span></span>
                        <span className="tabular-nums text-zinc-600">{formatINR(b.openPaise)} open</span>
                        {manual && <input aria-label={`Amount for ${b.orderNo}`} inputMode="decimal" value={picked[b.orderId] ?? ''} placeholder="0" onChange={(e) => setPicked((p) => ({ ...p, [b.orderId]: e.target.value }))}
                          onFocus={() => !picked[b.orderId] && setPicked((p) => ({ ...p, [b.orderId]: paiseToInput(Math.min(b.openPaise, Math.max(0, amountPaise - splitSum))) }))}
                          className="h-8 w-28 rounded-md border border-zinc-200 px-2 text-right tabular-nums outline-none focus:border-indigo-500" />}
                      </li>
                    ))}
                  </ul>
                  {manual && <p className={cn('border-t border-zinc-100 px-4 py-2 text-xs', splitSum > amountPaise ? 'text-rose-600' : 'text-zinc-500')}>Applied {formatINR(splitSum)} of {formatINR(amountPaise)}. The rest stays as advance.</p>}
                </div>
              )}
            </>
          )}
          {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">{error}</p>}
        </div>
      </Modal>
    </>
  )
}
