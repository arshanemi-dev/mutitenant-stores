'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { ChevronDown, Download, FileText, MessageCircle } from 'lucide-react'
import { api, errorText } from '@/lib/client/api'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { Textarea } from '@/components/ui/Field'
import { useToast } from '@/components/ui/Toast'

const LABEL: Record<string, string> = { confirmed: 'Confirm order', packed: 'Mark packed', dispatched: 'Mark dispatched', delivered: 'Mark delivered', cancelled: 'Cancel order', returned: 'Mark returned' }

export function OrderActions({ storeSlug, orderId, status, next, shareUrl, orderNo, totalText, customerMobile }: {
  storeSlug: string; orderId: string; status: string; next: string[]; shareUrl: string | null; orderNo: string; totalText: string; customerMobile?: string | null
}) {
  const router = useRouter()
  const toast = useToast()
  const [target, setTarget] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const bill = `/api/admin/${storeSlug}/orders/${orderId}/bill`
  const forward = next.filter((s) => !['cancelled', 'returned'].includes(s))
  const back = next.filter((s) => ['cancelled', 'returned'].includes(s))
  const wa = shareUrl ? `https://wa.me/${customerMobile ? customerMobile.replace(/\D/g, '') : ''}?text=${encodeURIComponent(`Bill ${orderNo} for ${totalText}: ${shareUrl}`)}` : null

  async function change(to: string) {
    setBusy(true)
    try {
      await api(`/api/admin/${storeSlug}/orders/${orderId}`, { method: 'PATCH', body: { status: to, note: note || undefined } })
      toast.success('Order updated'); setTarget(null); setNote(''); router.refresh()
    } catch (e) { toast.error('Could not update the order', errorText(e)) } finally { setBusy(false) }
  }
  return (
    <>
      <Button variant="outline" href={bill} icon={<FileText className="size-4" />}>View bill</Button>
      <a href={`${bill}?download=1`} className="inline-flex h-10 items-center rounded-lg border border-zinc-200 bg-white px-3 text-zinc-700 shadow-xs hover:bg-zinc-50" aria-label="Download bill"><Download className="size-4" /></a>
      {wa && <a href={wa} target="_blank" rel="noopener" className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#25D366] px-4 text-sm font-medium text-white shadow-sm hover:brightness-95"><MessageCircle className="size-4" /> Share</a>}
      {back.length > 0 && <Button variant="ghost" className="text-rose-600 hover:bg-rose-50" onClick={() => setTarget(back[0])}>{LABEL[back[0]]}</Button>}
      {forward.map((s) => <Button key={s} onClick={() => (s === 'dispatched' ? setTarget(s) : change(s))} loading={busy && target === null} icon={s === 'dispatched' ? <ChevronDown className="size-4 -rotate-90" /> : undefined}>{LABEL[s]}</Button>)}
      <Modal open={!!target} onClose={() => setTarget(null)} title={target ? LABEL[target] : ''} size="sm"
        description={target === 'cancelled' || target === 'returned' ? 'Stock goes back, and a credit note cancels the bill amount in the customer’s account. Money already received stays as advance.' : undefined}
        footer={<><Button variant="outline" onClick={() => setTarget(null)}>Back</Button><Button variant={target === 'cancelled' || target === 'returned' ? 'danger' : 'primary'} loading={busy} onClick={() => target && change(target)}>{target ? LABEL[target] : ''}</Button></>}>
        <Textarea label={target === 'dispatched' ? 'Dispatch note (transport, LR no.)' : 'Note (optional)'} rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
      </Modal>
      {status === 'delivered' && null}
    </>
  )
}
