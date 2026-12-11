'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { History, SlidersHorizontal } from 'lucide-react'
import { api, errorText, fieldErrors } from '@/lib/client/api'
import { cn } from '@/lib/shared/cn'
import { formatDate } from '@/lib/shared/text'
import { STOCK_REASONS } from '@/lib/shared/schemas'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { Input, Select } from '@/components/ui/Field'
import { Spinner } from '@/components/ui/Spinner'
import { useToast } from '@/components/ui/Toast'

type Item = { productId: string; nodeId: string | null; name: string; stock: number | null; tracked: boolean; unit: string }
type Mode = 'add' | 'remove' | 'set'
const DEFAULT_REASON: Record<Mode, keyof typeof STOCK_REASONS> = { add: 'purchase', remove: 'damage', set: 'correction' }
const MOVE_LABEL: Record<string, string> = { ...STOCK_REASONS, order: 'Order confirmed', cancel: 'Order cancelled', reopen: 'Order reopened', opening: 'Opening stock', import: 'Import' }

export function StockActions({ storeSlug, item }: { storeSlug: string; item: Item }) {
  const router = useRouter()
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [hist, setHist] = useState(false)
  const [mode, setMode] = useState<Mode>(item.tracked ? 'add' : 'set')
  const [qty, setQty] = useState('')
  const [reason, setReason] = useState<keyof typeof STOCK_REASONS>(item.tracked ? 'purchase' : 'correction')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [moves, setMoves] = useState<any[] | null>(null)
  const now = item.stock ?? 0
  const n = Math.max(0, Math.trunc(Number(qty) || 0))
  const after = mode === 'add' ? now + n : mode === 'remove' ? now - n : n

  useEffect(() => {
    if (!hist) return
    setMoves(null)
    api<{ moves: any[] }>(`/api/admin/${storeSlug}/inventory/movements?productId=${item.productId}&nodeId=${item.nodeId ?? ''}`).then((r) => setMoves(r.moves)).catch(() => setMoves([]))
  }, [hist, storeSlug, item.productId, item.nodeId])

  async function save() {
    setBusy(true); setError('')
    try {
      const r = await api<{ stock: number }>(`/api/admin/${storeSlug}/inventory`, { body: { productId: item.productId, nodeId: item.nodeId, mode, qty: n, reason, note: note || undefined } })
      toast.success('Stock saved', `${item.name}: ${r.stock} ${item.unit}`)
      setOpen(false); setQty(''); setNote(''); router.refresh()
    } catch (e) { setError(fieldErrors(e).qty ?? errorText(e)) } finally { setBusy(false) }
  }

  return (
    <div className="flex justify-end gap-1.5">
      <Button size="sm" variant="ghost" icon={<History className="size-4" />} onClick={() => setHist(true)} aria-label={`Stock history of ${item.name}`}>History</Button>
      <Button size="sm" variant="outline" icon={<SlidersHorizontal className="size-4" />} onClick={() => setOpen(true)}>{item.tracked ? 'Adjust' : 'Track stock'}</Button>

      <Modal open={open} onClose={() => setOpen(false)} title={item.tracked ? 'Adjust stock' : 'Start tracking stock'} description={item.name} size="sm"
        footer={<><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button loading={busy} disabled={!qty || (mode !== 'set' && n === 0) || after < 0} onClick={save}>Save</Button></>}>
        <div className="space-y-4">
          {item.tracked && (
            <div className="grid grid-cols-3 rounded-lg bg-zinc-100 p-0.5 text-sm font-medium">
              {(['add', 'remove', 'set'] as const).map((m) => (
                <button key={m} type="button" onClick={() => { setMode(m); setReason(DEFAULT_REASON[m]) }} className={cn('rounded-md py-1.5', mode === m ? 'bg-white shadow-sm' : 'text-zinc-500')}>
                  {m === 'add' ? 'Add' : m === 'remove' ? 'Remove' : 'Set exact'}
                </button>
              ))}
            </div>
          )}
          <Input label={mode === 'set' ? 'Count now' : mode === 'add' ? 'Units to add' : 'Units to remove'} type="number" min={0} inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} error={error} autoFocus suffix={item.unit} />
          <div className="flex items-center justify-between rounded-lg bg-zinc-50 px-3 py-2.5 text-sm">
            <span className="text-zinc-500">Now {item.tracked ? now : '—'} → after</span>
            <span className={cn('text-base font-semibold tabular-nums', after < 0 ? 'text-rose-600' : 'text-zinc-900')}>{qty ? after : '—'}</span>
          </div>
          <Select label="Reason" value={reason} onChange={(e) => setReason(e.target.value as keyof typeof STOCK_REASONS)}>
            {Object.entries(STOCK_REASONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
          <Input label="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Supplier bill no., what happened…" />
        </div>
      </Modal>

      <Modal open={hist} onClose={() => setHist(false)} title="Stock history" description={item.name} side>
        {!moves ? <div className="grid place-items-center py-10"><Spinner className="text-zinc-400" /></div> : moves.length === 0 ? <p className="py-6 text-center text-sm text-zinc-500">No changes yet.</p> : (
          <ol className="space-y-3">
            {moves.map((m) => (
              <li key={m.id} className="flex items-start justify-between gap-3 rounded-lg border border-zinc-100 px-3 py-2.5">
                <div className="min-w-0 text-sm">
                  <p className="font-medium text-zinc-900">{MOVE_LABEL[m.reason] ?? m.reason}{m.order_no ? ` · ${m.order_no}` : ''}</p>
                  <p className="text-xs text-zinc-500">{formatDate(m.created_at, true)}{m.actor_name ? ` · ${m.actor_name}` : ''}</p>
                  {m.note && <p className="mt-1 text-xs text-zinc-600">{m.note}</p>}
                </div>
                <div className="text-right">
                  <p className={cn('text-sm font-semibold tabular-nums', m.delta > 0 ? 'text-emerald-600' : 'text-rose-600')}>{m.delta > 0 ? `+${m.delta}` : m.delta}</p>
                  {m.stock_after != null && <p className="text-xs tabular-nums text-zinc-500">= {m.stock_after}</p>}
                </div>
              </li>
            ))}
          </ol>
        )}
      </Modal>
    </div>
  )
}
