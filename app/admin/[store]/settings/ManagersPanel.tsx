'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { BadgeCheck, MessageCircle, Plus, ShieldAlert, Trash2 } from 'lucide-react'
import { api, errorText, fieldErrors } from '@/lib/client/api'
import { formatDate, maskMobile } from '@/lib/shared/text'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Card, CardBody, CardHeader, EmptyState } from '@/components/ui/Card'
import { Input } from '@/components/ui/Field'
import { Modal } from '@/components/ui/Modal'
import { OtpInput } from '@/components/ui/OtpInput'
import { Switch } from '@/components/ui/Switch'
import { useToast } from '@/components/ui/Toast'

type M = { id: string; name: string; mobile: string; is_active: boolean; verified_at: string | null; last_sent_at: string | null; created_at: string }

export function ManagersPanel({ storeSlug, managers, admin }: { storeSlug: string; managers: M[]; admin: { mobile: string | null; verified: boolean } }) {
  const router = useRouter()
  const toast = useToast()
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [mobile, setMobile] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [verify, setVerify] = useState<{ id: string; name: string; mobile: string; challengeId: string } | null>(null)
  const [code, setCode] = useState('')
  const [codeError, setCodeError] = useState('')
  const base = `/api/admin/${storeSlug}/managers`

  async function add() {
    setBusy(true); setErrors({})
    try {
      const r = await api<{ id: string; challengeId: string }>(base, { body: { name, mobile } })
      setVerify({ id: r.id, name, mobile, challengeId: r.challengeId }); setCode(''); setCodeError('')
      setAdding(false); setName(''); setMobile(''); router.refresh()
    } catch (e) { setErrors(fieldErrors(e)); if (!Object.keys(fieldErrors(e)).length) toast.error('Could not add', errorText(e)) } finally { setBusy(false) }
  }
  async function resend(m: M) {
    try { const r = await api<{ challengeId: string }>(`${base}/${m.id}`, { method: 'PATCH', body: { action: 'resend' } }); setVerify({ id: m.id, name: m.name, mobile: m.mobile, challengeId: r.challengeId }); setCode(''); setCodeError('') }
    catch (e) { toast.error('Could not send the code', errorText(e)) }
  }
  async function check(value = code) {
    if (!verify || value.length !== 6) return
    setBusy(true); setCodeError('')
    try { await api(`${base}/${verify.id}`, { method: 'PATCH', body: { action: 'verify', challengeId: verify.challengeId, code: value } }); toast.success(`${verify.name} is verified`, 'They will get every new bill on WhatsApp.'); setVerify(null); router.refresh() }
    catch (e) { setCodeError(errorText(e)); setCode('') } finally { setBusy(false) }
  }
  async function patch(m: M, body: Record<string, unknown>, done: string) {
    try { await api(`${base}/${m.id}`, { method: 'PATCH', body }); toast.success(done); router.refresh() } catch (e) { toast.error('Could not save', errorText(e)) }
  }
  async function remove(m: M) {
    try { await api(`${base}/${m.id}`, { method: 'DELETE' }); toast.success('Removed'); router.refresh() } catch (e) { toast.error('Could not remove', errorText(e)) }
  }

  return (
    <div className="grid gap-6 xl:grid-cols-[1fr_340px]">
      <Card>
        <CardHeader title="Seller managers" description="Every new order’s bill goes to these WhatsApp numbers. A number gets bills only after it is verified with a code."
          action={<Button size="sm" icon={<Plus className="size-4" />} onClick={() => setAdding(true)}>Add number</Button>} />
        {managers.length === 0 ? <EmptyState icon={<MessageCircle className="size-5" />} title="No managers yet" description="Add your sales or dispatch team’s WhatsApp numbers." /> : (
          <ul className="divide-y divide-zinc-100">
            {managers.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center gap-4 px-5 py-4">
                <span className="grid size-10 place-items-center rounded-full bg-[#25D366]/10 text-[#128C7E]"><MessageCircle className="size-5" /></span>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-zinc-900">{m.name}
                    {m.verified_at ? <Badge tone="green"><BadgeCheck className="size-3" /> Verified</Badge> : <Badge tone="amber">Not verified</Badge>}
                  </p>
                  <p className="text-xs text-zinc-500">{m.mobile}{m.last_sent_at ? ` · last bill ${formatDate(m.last_sent_at, true)}` : ''}</p>
                </div>
                {m.verified_at ? <Switch size="sm" checked={m.is_active} onChange={(v) => patch(m, { action: 'active', active: v }, v ? 'Turned on' : 'Turned off')} /> : <Button size="sm" variant="outline" onClick={() => resend(m)}>Verify</Button>}
                <button onClick={() => remove(m)} className="rounded-lg p-2 text-zinc-400 hover:bg-rose-50 hover:text-rose-600" aria-label={`Remove ${m.name}`}><Trash2 className="size-4" /></button>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card className="h-fit">
        <CardHeader title="Your own number" />
        <CardBody className="text-sm">
          {admin.verified ? (
            <p className="flex items-start gap-2 text-emerald-700"><BadgeCheck className="mt-0.5 size-4 shrink-0" /> {maskMobile(admin.mobile)} was verified when you joined. Turn “Me” on in Bills settings to get bills too.</p>
          ) : (
            <p className="flex items-start gap-2 text-amber-700"><ShieldAlert className="mt-0.5 size-4 shrink-0" /> Your number is not verified. Ask the platform team.</p>
          )}
        </CardBody>
      </Card>

      <Modal open={adding} onClose={() => setAdding(false)} title="Add a seller manager" description="We send a 6-digit code to this WhatsApp number. Ask them for it." size="sm"
        footer={<><Button variant="outline" onClick={() => setAdding(false)}>Cancel</Button><Button loading={busy} onClick={add} disabled={!name || !mobile}>Send code</Button></>}>
        <div className="space-y-4">
          <Input label="Name" value={name} onChange={(e) => setName(e.target.value)} error={errors.name} placeholder="Dispatch desk" autoFocus />
          <Input label="WhatsApp number" value={mobile} onChange={(e) => setMobile(e.target.value)} error={errors.mobile} prefix="+91" inputMode="tel" placeholder="98765 43210" />
        </div>
      </Modal>
      <Modal open={!!verify} onClose={() => setVerify(null)} title={`Verify ${verify?.name ?? ''}`} description={`Enter the code sent on WhatsApp to ${verify?.mobile ?? ''}.`} size="sm"
        footer={<><Button variant="outline" onClick={() => setVerify(null)}>Later</Button><Button loading={busy} disabled={code.length !== 6} onClick={() => check()}>Verify</Button></>}>
        <OtpInput value={code} onChange={setCode} onComplete={check} error={!!codeError} />
        {codeError && <p className="mt-3 text-sm font-medium text-rose-600">{codeError}</p>}
      </Modal>
    </div>
  )
}
