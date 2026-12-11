'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Copy, Pause, Play, Send } from 'lucide-react'
import { api, errorText } from '@/lib/client/api'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { useToast } from '@/components/ui/Toast'

export function AdminActions({ id, status }: { id: string; status: string }) {
  const router = useRouter()
  const toast = useToast()
  const [busy, setBusy] = useState('')
  const [confirm, setConfirm] = useState(false)
  const [link, setLink] = useState('')
  async function run(action: string, extra: Record<string, unknown> = {}, done = 'Saved') {
    setBusy(action)
    try {
      const r = await api<{ inviteUrl?: string }>(`/api/master/admins/${id}`, { method: 'PATCH', body: { action, ...extra } })
      toast.success(done); setConfirm(false); router.refresh()
      if (r?.inviteUrl) setLink(r.inviteUrl)
    } catch (e) { toast.error('Could not do that', errorText(e)) } finally { setBusy('') }
  }
  if (status === 'invited') return (
    <>
      <Button variant="outline" loading={busy === 'resend'} icon={<Send className="size-4" />} onClick={() => run('resend', {}, 'New invite sent')}>Resend invite</Button>
      <InviteLinkModal link={link} onClose={() => setLink('')} />
    </>
  )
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

/** Shows the invite link so the master can also send it by hand (works even before WhatsApp/email are set up). */
export function InviteLinkModal({ link, onClose }: { link: string; onClose: () => void }) {
  const toast = useToast()
  async function copy() {
    try { await navigator.clipboard.writeText(link); toast.success('Link copied') } catch { toast.error('Could not copy', 'Select the link and copy it by hand.') }
  }
  return (
    <Modal open={!!link} onClose={onClose} title="Invite link" size="sm"
      footer={<><Button variant="outline" onClick={onClose}>Done</Button><Button icon={<Copy className="size-4" />} onClick={copy}>Copy link</Button></>}>
      <p className="text-sm text-zinc-600">We also sent this by WhatsApp and email (if set up). You can copy it and send it yourself. It works once and ends in 72 hours.</p>
      <input readOnly value={link} onFocus={(e) => e.currentTarget.select()} className="mt-3 w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 font-mono text-xs text-zinc-700" aria-label="Invite link" />
    </Modal>
  )
}
