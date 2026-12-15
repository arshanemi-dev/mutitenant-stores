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

/** How many stores this seller may have. Empty = no limit. */
export function StoreLimit({ id, maxStores, count }: { id: string; maxStores: number | null; count: number }) {
  const router = useRouter()
  const toast = useToast()
  const [v, setV] = useState(maxStores ? String(maxStores) : '')
  const [busy, setBusy] = useState(false)
  const n = v.trim() ? Math.max(1, Math.trunc(Number(v) || 0)) : null
  const changed = n !== maxStores
  async function save() {
    setBusy(true)
    try {
      await api(`/api/master/admins/${id}`, { method: 'PATCH', body: { action: 'max_stores', maxStores: n } })
      toast.success(n ? `Store limit set to ${n}` : 'Store limit removed'); router.refresh()
    } catch (e) { toast.error('Could not save', errorText(e)) } finally { setBusy(false) }
  }
  return (
    <div className="flex flex-wrap items-end gap-2 border-b border-zinc-100 px-5 py-3">
      <label className="min-w-0 flex-1">
        <span className="text-xs font-medium text-zinc-600">Store limit</span>
        <input type="number" min={1} value={v} onChange={(e) => setV(e.target.value)} placeholder="No limit"
          className="mt-1 h-9 w-full rounded-lg border border-zinc-300 px-3 text-sm outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/15" />
      </label>
      <Button size="sm" variant="outline" loading={busy} disabled={!changed} onClick={save}>Save</Button>
      <p className="w-full text-xs text-zinc-500">
        {maxStores ? `${count} of ${maxStores} stores used.` : `${count} store${count === 1 ? '' : 's'}, no limit.`}
        {n !== null && n < count ? ' Lower than today: existing stores stay, but no new ones.' : ''}
      </p>
    </div>
  )
}
