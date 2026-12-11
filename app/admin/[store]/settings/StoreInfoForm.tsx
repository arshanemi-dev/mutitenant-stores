'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Building2, ImagePlus, Lock, Trash2 } from 'lucide-react'
import { api, errorText } from '@/lib/client/api'
import { useForm } from '@/lib/client/useForm'
import { stateName } from '@/lib/shared/gstin'
import { Button } from '@/components/ui/Button'
import { Card, CardBody, CardHeader } from '@/components/ui/Card'
import { Input, Textarea } from '@/components/ui/Field'
import { Spinner } from '@/components/ui/Spinner'
import { useToast } from '@/components/ui/Toast'
import type { Company } from '@/lib/server/repos/stores'

export function StoreInfoForm({ storeSlug, storeName, profile, company, saveUrl, hideLogo }: { storeSlug: string; storeName: string; profile: Record<string, any>; company: Company; saveUrl?: string; hideLogo?: boolean }) {
  const router = useRouter()
  const toast = useToast()
  const f = useForm({
    storeName, displayName: profile.displayName ?? '', tagline: profile.tagline ?? '', about: profile.about ?? '', bannerTitle: profile.bannerTitle ?? '', bannerText: profile.bannerText ?? '',
    contactWhatsapp: profile.contactWhatsapp ?? '', contactEmail: profile.contactEmail ?? '',
  })
  async function save() {
    const r = await f.submit(saveUrl ?? `/api/admin/${storeSlug}/settings`, { section: 'profile', data: f.values }, 'PATCH')
    if (r) { toast.success('Store details saved'); router.refresh() }
  }
  const e = (k: string) => f.errors[`data.${k}`]
  return (
    <div className="grid gap-6 xl:grid-cols-[1fr_360px]">
      <div className="space-y-6">
        <Card>
          <CardHeader title="Store" description="Shown on your store’s home page and in the browser tab." />
          <CardBody className="grid gap-4 sm:grid-cols-2">
            <Input label="Store name" value={f.values.storeName} onChange={(x) => f.set('storeName', x.target.value)} error={e('storeName')} required />
            <Input label="Name on the store (optional)" value={f.values.displayName} onChange={(x) => f.set('displayName', x.target.value)} error={e('displayName')} hint="If different from the store name" />
            <Input label="Tagline" value={f.values.tagline} onChange={(x) => f.set('tagline', x.target.value)} error={e('tagline')} fieldClassName="sm:col-span-2" placeholder="Wholesale kurtis and sarees since 1998" />
            <Input label="Banner title" value={f.values.bannerTitle} onChange={(x) => f.set('bannerTitle', x.target.value)} error={e('bannerTitle')} />
            <Input label="Banner text" value={f.values.bannerText} onChange={(x) => f.set('bannerText', x.target.value)} error={e('bannerText')} />
            <Textarea label="About your company" rows={4} value={f.values.about} onChange={(x) => f.set('about', x.target.value)} error={e('about')} fieldClassName="sm:col-span-2" hint="Shown on the Company page." />
            <Input label="WhatsApp for customers" value={f.values.contactWhatsapp} onChange={(x) => f.set('contactWhatsapp', x.target.value)} error={e('contactWhatsapp')} prefix="+91" inputMode="tel" />
            <Input label="Email for customers" type="email" value={f.values.contactEmail} onChange={(x) => f.set('contactEmail', x.target.value)} error={e('contactEmail')} />
          </CardBody>
          <div className="flex items-center justify-end gap-3 border-t border-zinc-100 px-5 py-3">
            {f.error && <p className="mr-auto text-sm text-rose-600">{f.error}</p>}
            <Button loading={f.busy} onClick={save} disabled={!f.dirty}>Save</Button>
          </div>
        </Card>
      </div>
      <div className="space-y-6">
        {!hideLogo && <LogoCard storeSlug={storeSlug} url={profile.logoUrl} />}
        <Card>
          <CardHeader title={<span className="inline-flex items-center gap-2"><Building2 className="size-4 text-zinc-400" /> Company on bills</span>} description="Set by the platform team. Ask them to change it." />
          <CardBody className="space-y-1 text-sm text-zinc-700">
            <p className="font-semibold text-zinc-900">{company.companyName}</p>
            {company.gstin && <p className="font-mono text-xs">GSTIN {company.gstin}</p>}
            <p>{company.address1}{company.address2 ? `, ${company.address2}` : ''}</p>
            <p>{company.city} {company.pincode}, {stateName(company.stateCode)}</p>
            <p className="flex items-center gap-1.5 pt-2 text-xs text-zinc-500"><Lock className="size-3.5" /> Locked so bills stay correct</p>
          </CardBody>
        </Card>
      </div>
    </div>
  )
}

function LogoCard({ storeSlug, url }: { storeSlug: string; url?: string }) {
  const router = useRouter()
  const toast = useToast()
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  async function upload(file?: File) {
    if (!file) return
    if (file.size > 30 * 1024 * 1024) { toast.error('The logo is too big', 'Use a file under 30 MB.'); return }
    setBusy(true)
    try {
      const t = await api<{ uploadUrl: string }>(`/api/admin/${storeSlug}/uploads`, { body: { kind: 'logo', bytes: file.size, contentType: file.type || 'image/png' } })
      const res = await fetch(t.uploadUrl, { method: 'PUT', body: file, headers: { 'Content-Type': file.type || 'application/octet-stream' } })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(d.error ?? 'Upload failed')
      toast.success('Logo updated'); router.refresh()
    } catch (e) { toast.error('Could not upload the logo', errorText(e)) } finally { setBusy(false); if (input.current) input.current.value = '' }
  }
  async function remove() {
    setBusy(true)
    try { await api(`/api/admin/${storeSlug}/logo`, { method: 'DELETE' }); toast.success('Logo removed'); router.refresh() } catch (e) { toast.error('Could not remove', errorText(e)) } finally { setBusy(false) }
  }
  return (
    <Card>
      <CardHeader title="Logo" description="Square works best. Shown in the store header and on bills." />
      <CardBody className="flex items-center gap-4">
        <div className="grid size-20 shrink-0 place-items-center overflow-hidden rounded-2xl border border-zinc-200 bg-zinc-50">
          {busy ? <Spinner className="size-5 text-zinc-400" /> : url ? <img src={url} alt="Store logo" className="size-full object-contain" /> : <ImagePlus className="size-6 text-zinc-300" />}
        </div>
        <div className="flex flex-col gap-2">
          <Button size="sm" variant="outline" onClick={() => input.current?.click()} disabled={busy}>{url ? 'Change logo' : 'Upload logo'}</Button>
          {url && <Button size="sm" variant="ghost" className="text-rose-600" icon={<Trash2 className="size-4" />} onClick={remove} disabled={busy}>Remove</Button>}
          <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => upload(e.target.files?.[0])} />
        </div>
      </CardBody>
    </Card>
  )
}
