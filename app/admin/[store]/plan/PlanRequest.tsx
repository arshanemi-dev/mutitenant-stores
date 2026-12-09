'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Send } from 'lucide-react'
import { api, errorText } from '@/lib/client/api'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { Textarea } from '@/components/ui/Field'
import { useToast } from '@/components/ui/Toast'

export function PlanRequest({ storeSlug, kind, planId, label, full }: { storeSlug: string; kind: 'renew' | 'change'; planId?: string; label: string; full?: boolean }) {
  const router = useRouter()
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <>
      <Button full={full} variant={kind === 'renew' ? 'primary' : 'outline'} icon={<Send className="size-4" />} onClick={() => setOpen(true)}>{label}</Button>
      <Modal open={open} onClose={() => setOpen(false)} title={label} size="sm" description="The platform team gets your request and contacts you for the payment."
        footer={<><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button loading={busy} onClick={async () => {
          setBusy(true)
          try { await api(`/api/admin/${storeSlug}/plan-request`, { body: { kind, planId, message: message || undefined } }); toast.success('Request sent'); setOpen(false); router.refresh() }
          catch (e) { toast.error('Could not send', errorText(e)) } finally { setBusy(false) }
        }}>Send request</Button></>}>
        <Textarea label="Message (optional)" rows={3} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Please renew for 3 months. Paying by UPI." />
      </Modal>
    </>
  )
}
