'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { RotateCcw } from 'lucide-react'
import { api, errorText } from '@/lib/client/api'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { Textarea } from '@/components/ui/Field'
import { useToast } from '@/components/ui/Toast'

const LABEL: Record<string, string> = { confirmed: 'Accept order', packed: 'Mark packed', dispatched: 'Mark dispatched', delivered: 'Mark delivered', cancelled: 'Cancel order', returned: 'Mark returned' }

export function OrderActions({ storeSlug, orderId, status, next, invoiced }: { storeSlug: string; orderId: string; status: string; next: string[]; invoiced: boolean }) {
  const router = useRouter()
  const toast = useToast()
  const [target, setTarget] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const forward = next.filter((s) => !['cancelled', 'returned'].includes(s))
  const back = next.filter((s) => ['cancelled', 'returned'].includes(s))
  const danger = target === 'cancelled' || target === 'returned'

  async function change(to: string) {
    setBusy(true)
    try {
      await api(`/api/admin/${storeSlug}/orders/${orderId}`, { method: 'PATCH', body: { status: to, note: note || undefined } })
      toast.success('Order updated'); setTarget(null); setNote(''); router.refresh()
    } catch (e) { toast.error('Could not update the order', errorText(e)) } finally { setBusy(false) }
  }
  async function reopen() {
    setBusy(true)
    try { await api(`/api/admin/${storeSlug}/orders/${orderId}/reopen`, { body: {} }); toast.success('Order reopened', 'You and the buyer can change it again. The buyer confirms once more.'); router.refresh() }
    catch (e) { toast.error('Could not reopen', errorText(e)) } finally { setBusy(false) }
  }
  return (
    <>
      {status === 'placed' && !invoiced && <Button variant="outline" loading={busy && !target} icon={<RotateCcw className="size-4" />} onClick={reopen}>Reopen for changes</Button>}
      {back.length > 0 && <Button variant="ghost" className="text-rose-600 hover:bg-rose-50" onClick={() => setTarget(back[0])}>{LABEL[back[0]]}</Button>}
      {forward.map((s) => <Button key={s} onClick={() => setTarget(s)}>{LABEL[s]}</Button>)}
      <Modal open={!!target} onClose={() => setTarget(null)} title={target ? LABEL[target] : ''} size="sm"
        description={danger ? (status === 'pending' ? 'The open order is closed. Nothing else changes.' : `Stock goes back.${invoiced ? ' A credit note cancels the bill amount; money already received stays as advance.' : ''}`) : undefined}
        footer={<><Button variant="outline" onClick={() => setTarget(null)}>Back</Button><Button variant={danger ? 'danger' : 'primary'} loading={busy} onClick={() => target && change(target)}>{target ? LABEL[target] : ''}</Button></>}>
        <Textarea label={target === 'dispatched' ? 'Dispatch note (transport, LR no.)' : 'Note (optional)'} rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
      </Modal>
    </>
  )
}
