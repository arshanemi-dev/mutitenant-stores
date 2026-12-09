'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Pause, Play, Send } from 'lucide-react'
import { api, errorText } from '@/lib/client/api'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { useToast } from '@/components/ui/Toast'

export function AdminActions({ id, status }: { id: string; status: string }) {
  const router = useRouter()
  const toast = useToast()
  const [busy, setBusy] = useState('')
  const [confirm, setConfirm] = useState(false)
  async function run(action: string, extra: Record<string, unknown> = {}, done = 'Saved') {
    setBusy(action)
    try {
      await api(`/api/master/admins/${id}`, { method: 'PATCH', body: { action, ...extra } })
      toast.success(done); setConfirm(false); router.refresh()
    } catch (e) { toast.error('Could not do that', errorText(e)) } finally { setBusy('') }
  }
  if (status === 'invited') return <Button variant="outline" loading={busy === 'resend'} icon={<Send className="size-4" />} onClick={() => run('resend', {}, 'New invite sent')}>Resend invite</Button>
  return (
    <>
      {status === 'paused'
        ? <Button variant="success" loading={busy === 'status'} icon={<Play className="size-4" />} onClick={() => run('status', { status: 'active' }, 'Admin is active again')}>Unpause admin</Button>
        : <Button variant="outline" icon={<Pause className="size-4" />} onClick={() => setConfirm(true)}>Pause admin</Button>}
      <Modal open={confirm} onClose={() => setConfirm(false)} title="Pause this admin?" size="sm"
        footer={<><Button variant="outline" onClick={() => setConfirm(false)}>Cancel</Button><Button variant="danger" loading={busy === 'status'} onClick={() => run('status', { status: 'paused' }, 'Admin paused')}>Pause admin</Button></>}>
        <p className="text-sm text-zinc-600">They are logged out at once and can’t log in. Their stores stop taking orders. Nothing is deleted, and you can unpause any time.</p>
      </Modal>
    </>
  )
}
