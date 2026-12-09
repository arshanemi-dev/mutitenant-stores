'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { api, errorText } from '@/lib/client/api'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { Input } from '@/components/ui/Field'
import { useToast } from '@/components/ui/Toast'

export function VoidPayment({ storeSlug, paymentId }: { storeSlug: string; paymentId: string }) {
  const router = useRouter()
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <>
      <button onClick={() => setOpen(true)} className="text-xs font-medium text-zinc-500 hover:text-rose-600">Void</button>
      <Modal open={open} onClose={() => setOpen(false)} title="Void this payment?" size="sm" description="The payment stays in the history, marked void, and the amount goes back into the customer’s dues."
        footer={<><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button variant="danger" loading={busy} disabled={reason.trim().length < 3} onClick={async () => {
          setBusy(true)
          try { await api(`/api/admin/${storeSlug}/payments/${paymentId}`, { method: 'PATCH', body: { action: 'void', reason } }); toast.success('Payment voided'); setOpen(false); router.refresh() }
          catch (e) { toast.error('Could not void', errorText(e)) } finally { setBusy(false) }
        }}>Void payment</Button></>}>
        <Input label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Entered twice by mistake" autoFocus />
      </Modal>
    </>
  )
}
