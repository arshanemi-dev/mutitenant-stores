'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { CheckCircle2, Database, PlugZap, Unplug } from 'lucide-react'
import { api, errorText, fieldErrors } from '@/lib/client/api'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Field'
import { Modal } from '@/components/ui/Modal'
import { useToast } from '@/components/ui/Toast'

/** Master admin: connect the seller's own Supabase. Photos then go to its Storage, always max 1 GB. */
export function OwnSupabase({ storeId, connected, savedUrl, hasDb, checkedAt }: { storeId: string; connected: boolean; savedUrl: string | null; hasDb: boolean; checkedAt: string | null }) {
  const router = useRouter()
  const toast = useToast()
  const [editing, setEditing] = useState(!connected)
  const [url, setUrl] = useState(savedUrl ?? '')
  const [secretKey, setSecretKey] = useState('')
  const [dbUrl, setDbUrl] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState('')
  const [confirmOff, setConfirmOff] = useState(false)
  const sameProject = !!savedUrl && url.trim().replace(/\/+$/, '') === savedUrl

  async function connect(e: React.FormEvent) {
    e.preventDefault()
    setBusy('connect'); setErrors({})
    try {
      const r = await api<{ bucket: string; database: string }>(`/api/master/stores/${storeId}`, { method: 'PATCH', body: { action: 'own_supabase_connect', url, secretKey: secretKey || undefined, dbUrl: dbUrl || undefined } })
      toast.success('Seller’s Supabase connected', `Photo bucket ${r.bucket === 'created' ? 'created' : 'found'}${r.database === 'ok' ? ', database reachable' : ''}. New photos go there (1 GB).`)
      setSecretKey(''); setDbUrl(''); setEditing(false); router.refresh()
    } catch (err) {
      setErrors(fieldErrors(err)); toast.error('Could not connect', errorText(err))
    } finally { setBusy('') }
  }
  async function disconnect() {
    setBusy('off')
    try {
      await api(`/api/master/stores/${storeId}`, { method: 'PATCH', body: { action: 'own_supabase_disconnect' } })
      toast.success('Back to platform storage'); setConfirmOff(false); router.refresh()
    } catch (err) { toast.error('Could not do that', errorText(err)) } finally { setBusy('') }
  }

  return (
    <div className="space-y-4 px-5 py-4">
      {connected && !editing ? (
        <>
          <div className="flex items-start gap-3 rounded-lg bg-emerald-50 px-3 py-2.5 text-sm text-emerald-800">
            <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
            <div className="min-w-0">
              <p className="font-medium">Connected · <span className="break-all font-mono text-xs">{savedUrl}</span></p>
              <p className="text-xs">Photos go to its Storage (bucket <span className="font-mono">store-media</span>), max <b>1 GB</b>.{hasDb ? ' Database address saved.' : ''}{checkedAt ? ` Checked ${new Date(checkedAt).toLocaleDateString('en-IN')}.` : ''}</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" icon={<PlugZap className="size-4" />} onClick={() => setEditing(true)}>Change keys / test again</Button>
            <Button size="sm" variant="ghost" className="text-zinc-500 hover:text-rose-600" icon={<Unplug className="size-4" />} onClick={() => setConfirmOff(true)}>Disconnect</Button>
          </div>
        </>
      ) : (
        <form onSubmit={connect} className="space-y-3" noValidate>
          <Input label="Project URL" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://abcd.supabase.co" error={errors.url} hint="Supabase → Project Settings → API" required autoComplete="off" spellCheck={false} />
          <Input label="Secret key (service_role)" type="password" value={secretKey} onChange={(e) => setSecretKey(e.target.value)} error={errors.secretKey}
            placeholder={sameProject ? '•••••••• saved — leave empty to keep' : 'eyJ… or sb_secret_…'} hint="Not the anon / publishable key. Saved encrypted, never shown again." autoComplete="new-password" required={!sameProject} />
          <Input label="Database URL (optional)" type="password" value={dbUrl} onChange={(e) => setDbUrl(e.target.value)} error={errors.dbUrl}
            placeholder={sameProject && hasDb ? '•••••••• saved — leave empty to keep' : 'postgresql://postgres.abcd:…@…pooler.supabase.com:6543/postgres'} hint="Transaction pooler URI. Saved now for moving the store’s data later; it is tested if given." autoComplete="new-password" />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm" icon={<Database className="size-4" />} loading={busy === 'connect'} disabled={!url.trim() || (!secretKey && !sameProject)}>Test and connect</Button>
            {connected && <Button size="sm" variant="ghost" onClick={() => { setEditing(false); setErrors({}) }}>Cancel</Button>}
          </div>
          <p className="text-xs text-zinc-500">We check the keys, create a public bucket <span className="font-mono">store-media</span> if missing, and save + delete a test file. The store’s photo limit becomes 1 GB.</p>
        </form>
      )}
      <Modal open={confirmOff} onClose={() => setConfirmOff(false)} title="Disconnect the seller’s Supabase?" size="sm"
        footer={<><Button variant="outline" onClick={() => setConfirmOff(false)}>Cancel</Button><Button variant="danger" loading={busy === 'off'} onClick={disconnect}>Disconnect</Button></>}>
        <p className="text-sm text-zinc-600">New photos go to platform storage again (1 GB). Photos already in the seller’s project stay there and keep showing.</p>
      </Modal>
    </div>
  )
}
