'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Building2, Eye, EyeOff, MapPin, FileText, ImagePlus, Lock, ShieldCheck, Trash2, Truck } from 'lucide-react'
import { api, errorText } from '@/lib/client/api'
import { uploadPhoto } from '@/lib/client/upload'
import { useForm } from '@/lib/client/useForm'
import { stateName, STATES } from '@/lib/shared/gstin'
import { Button } from '@/components/ui/Button'
import { Card, CardBody, CardHeader } from '@/components/ui/Card'
import { Input, Select, Textarea } from '@/components/ui/Field'
import { Switch } from '@/components/ui/Switch'
import { cn } from '@/lib/shared/cn'
import { Spinner } from '@/components/ui/Spinner'
import { useToast } from '@/components/ui/Toast'
import type { Company } from '@/lib/server/repos/stores'

/** apiBase: the panel the photos are uploaded through — the seller's (/api/admin/{slug}) or the master's (/api/master/stores/{id}). */
export function StoreInfoForm({ storeSlug, storeName, profile, company, saveUrl, apiBase }: { storeSlug: string; storeName: string; profile: Record<string, any>; company: Company; saveUrl?: string; apiBase?: string }) {
  const base = apiBase ?? `/api/admin/${storeSlug}`
  const router = useRouter()
  const toast = useToast()
  const f = useForm({
    storeName, displayName: profile.displayName ?? '', tagline: profile.tagline ?? '', about: profile.about ?? '', bannerTitle: profile.bannerTitle ?? '', bannerText: profile.bannerText ?? '',
    heroShow: profile.heroShow !== false, heroPoints: profile.heroPoints !== false, heroText: profile.heroText !== false, heroImageFocus: (profile.heroImageFocus ?? 'center') as 'top' | 'center' | 'bottom',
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
            <Textarea label="About your company" rows={4} value={f.values.about} onChange={(x) => f.set('about', x.target.value)} error={e('about')} fieldClassName="sm:col-span-2" hint="Shown on the Company page." />
            <Input label="WhatsApp for customers" value={f.values.contactWhatsapp} onChange={(x) => f.set('contactWhatsapp', x.target.value)} error={e('contactWhatsapp')} prefix="+91" inputMode="tel" />
            <Input label="Email for customers" type="email" value={f.values.contactEmail} onChange={(x) => f.set('contactEmail', x.target.value)} error={e('contactEmail')} />
          </CardBody>
          <div className="flex items-center justify-end gap-3 border-t border-zinc-100 px-5 py-3">
            {f.error && <p className="mr-auto text-sm text-rose-600">{f.error}</p>}
            <Button loading={f.busy} onClick={save} disabled={!f.dirty}>Save</Button>
          </div>
        </Card>
        <HeroCard storeSlug={storeSlug} name={f.values.displayName || f.values.storeName} imageUrl={profile.heroImageUrl} base={base}
          values={f.values} set={f.set} e={e} footer={<>
            {f.error && <p className="mr-auto text-sm text-rose-600">{f.error}</p>}
            <Button loading={f.busy} onClick={save} disabled={!f.dirty}>Save</Button>
          </>} />
      </div>
      <div className="space-y-6">
        <LogoCard storeSlug={storeSlug} base={base} url={profile.logoUrl} />
        <CompanyCard storeSlug={storeSlug} company={company} canEdit={!apiBase} />
      </div>
    </div>
  )
}

function LogoCard({ storeSlug, base, url }: { storeSlug: string; base: string; url?: string }) {
  const router = useRouter()
  const toast = useToast()
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  async function upload(file?: File) {
    if (!file) return
    if (file.size > 30 * 1024 * 1024) { toast.error('The logo is too big', 'Use a file under 30 MB.'); return }
    setBusy(true)
    try {
      await uploadPhoto(storeSlug, file, { kind: 'logo' }, `${base}/uploads`)
      toast.success('Logo updated'); router.refresh()
    } catch (e) { toast.error('Could not upload the logo', errorText(e)) } finally { setBusy(false); if (input.current) input.current.value = '' }
  }
  async function remove() {
    setBusy(true)
    try { await api(`${base}/logo`, { method: 'DELETE' }); toast.success('Logo removed'); router.refresh() } catch (e) { toast.error('Could not remove', errorText(e)) } finally { setBusy(false) }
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

type HeroValues = { tagline: string; bannerTitle: string; bannerText: string; heroShow: boolean; heroPoints: boolean; heroText: boolean; heroImageFocus: 'top' | 'center' | 'bottom' }

/** Home page hero: show/hide, photo (uploads at once), texts and highlight lines (saved with the form). Live preview on top. */
function HeroCard({ storeSlug, name, imageUrl, base, values: v, set, e, footer }: {
  storeSlug: string; name: string; imageUrl?: string; base: string
  values: HeroValues; set: (k: any, v: any) => void; e: (k: string) => string | undefined; footer: React.ReactNode
}) {
  const router = useRouter()
  const toast = useToast()
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  async function upload(file?: File) {
    if (!file) return
    if (file.size > 30 * 1024 * 1024) { toast.error('The photo is too big', 'Use a file under 30 MB.'); return }
    setBusy(true)
    try {
      await uploadPhoto(storeSlug, file, { kind: 'hero' }, `${base}/uploads`)
      toast.success('Hero photo updated', 'It is live on your store now.'); router.refresh()
    } catch (err) { toast.error('Could not upload the photo', errorText(err)) } finally { setBusy(false); if (input.current) input.current.value = '' }
  }
  async function remove() {
    setBusy(true)
    try { await api(`${base}/hero`, { method: 'DELETE' }); toast.success('Hero photo removed'); router.refresh() }
    catch (err) { toast.error('Could not remove', errorText(err)) } finally { setBusy(false) }
  }
  const focus = { top: 'object-top', center: 'object-center', bottom: 'object-bottom' }[v.heroImageFocus]
  const photoOnly = !!imageUrl && !v.heroText // the photo alone, whole, no text or shade

  return (
    <Card>
      <CardHeader title="Home page hero" description="The big banner at the top of your store’s home page." />
      <CardBody className="space-y-5">
        <Switch checked={v.heroShow} onChange={(x) => set('heroShow', x)} label={v.heroShow ? 'Shown on the home page' : 'Hidden'}
          description={v.heroShow ? 'Customers see it above your products.' : 'Your products start right at the top.'} />

        {/* Preview: same look as the store, smaller. */}
        <div className={cn('relative overflow-hidden rounded-xl border border-zinc-200 transition', !v.heroShow && 'opacity-40 grayscale')}>
          {photoOnly ? (
            <div className="relative bg-zinc-100">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={imageUrl} alt="" className={cn('block h-auto max-h-52 w-full object-cover', focus)} />
              {busy && <div className="absolute inset-0 grid place-items-center bg-black/30"><Spinner className="size-6 text-white" /></div>}
              {!v.heroShow && <span className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-full bg-white/90 px-2 py-0.5 text-xs font-medium text-zinc-700"><EyeOff className="size-3" /> Hidden</span>}
            </div>
          ) : (
          <div className={cn('relative flex min-h-44 flex-col justify-center p-5 sm:min-h-52 sm:p-7', imageUrl ? 'bg-zinc-900 text-white' : 'bg-indigo-600 text-white')}>
            {imageUrl && <>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={imageUrl} alt="" className={cn('absolute inset-0 size-full object-cover', focus)} />
              <div className="absolute inset-0 bg-gradient-to-r from-black/70 via-black/45 to-black/10" />
            </>}
            {busy && <div className="absolute inset-0 grid place-items-center bg-black/30"><Spinner className="size-6 text-white" /></div>}
            <div className="relative">
              {v.tagline && <p className="text-[10px] font-semibold uppercase tracking-[0.18em] opacity-80">{v.tagline}</p>}
              <p className="mt-1.5 max-w-md text-xl font-bold leading-tight sm:text-2xl">{v.bannerTitle || `Welcome to ${name}`}</p>
              <p className="mt-2 max-w-sm text-xs opacity-90 sm:text-sm">{v.bannerText || 'Browse the catalog, add to cart and get your GST bill on WhatsApp.'}</p>
              {v.heroPoints && <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-[11px] opacity-90">
                <span className="inline-flex items-center gap-1"><FileText className="size-3" /> GST bill with every order</span>
                <span className="inline-flex items-center gap-1"><ShieldCheck className="size-3" /> Login with a one-time code</span>
                <span className="inline-flex items-center gap-1"><Truck className="size-3" /> Fast dispatch</span>
              </div>}
            </div>
            {!v.heroShow && <span className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-full bg-white/90 px-2 py-0.5 text-xs font-medium text-zinc-700"><EyeOff className="size-3" /> Hidden</span>}
          </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" icon={<ImagePlus className="size-4" />} onClick={() => input.current?.click()} disabled={busy}>{imageUrl ? 'Change photo' : 'Add photo'}</Button>
          {imageUrl && <Button size="sm" variant="ghost" className="text-rose-600" icon={<Trash2 className="size-4" />} onClick={remove} disabled={busy}>Remove photo</Button>}
          <p className="w-full text-xs text-zinc-500">Wide photos work best (e.g. 2000 × 800). Without a photo, your theme colour is used. The photo is saved at once.</p>
          <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(x) => upload(x.target.files?.[0])} />
        </div>

        {imageUrl && (
          <Switch checked={v.heroText} onChange={(x) => set('heroText', x)} label="Show text on the photo"
            description={v.heroText ? 'Title, text and highlight lines on a dark shade.' : 'Only your photo, sharp — no text, no shade. Good for banners with their own text. Height is capped so products stay near the top.'} />
        )}
        {photoOnly && (
          <Select label="Photo position" value={v.heroImageFocus} onChange={(x) => set('heroImageFocus', x.target.value)} hint="If the photo is taller than the banner, this part stays in view" fieldClassName="sm:max-w-xs">
            <option value="top">Top</option><option value="center">Middle</option><option value="bottom">Bottom</option>
          </Select>
        )}

        {!photoOnly && <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Small line on top" value={v.tagline} onChange={(x) => set('tagline', x.target.value)} error={e('tagline')} fieldClassName="sm:col-span-2" placeholder="Wholesale kurtis and sarees since 1998" />
          <Input label="Title" value={v.bannerTitle} onChange={(x) => set('bannerTitle', x.target.value)} error={e('bannerTitle')} placeholder={`Welcome to ${name}`} />
          <Input label="Text" value={v.bannerText} onChange={(x) => set('bannerText', x.target.value)} error={e('bannerText')} placeholder="New festive collection is here" />
          {imageUrl && (
            <Select label="Photo position" value={v.heroImageFocus} onChange={(x) => set('heroImageFocus', x.target.value)} hint="Which part stays in view on small screens">
              <option value="top">Top</option><option value="center">Middle</option><option value="bottom">Bottom</option>
            </Select>
          )}
          <div className={cn('flex items-end', !imageUrl && 'sm:col-span-2')}>
            <Switch checked={v.heroPoints} onChange={(x) => set('heroPoints', x)} label="Show the 3 highlight lines" description="GST bill · one-time code login · fast dispatch" />
          </div>
        </div>}
        <p className="flex items-center gap-1.5 text-xs text-zinc-500"><Eye className="size-3.5" /> Show/hide, texts and position go live when you click Save.</p>
      </CardBody>
      <div className="flex items-center justify-end gap-3 border-t border-zinc-100 px-5 py-3">{footer}</div>
    </Card>
  )
}

/** Company on bills: name and GSTIN are set by the platform; the seller can change the address. */
function CompanyCard({ storeSlug, company: c, canEdit }: { storeSlug: string; company: Company; canEdit: boolean }) {
  const router = useRouter()
  const toast = useToast()
  const [editing, setEditing] = useState(false)
  const f = useForm({ address1: c.address1, address2: c.address2 ?? '', city: c.city, stateCode: c.stateCode, pincode: c.pincode })
  const stateLocked = !!c.gstin // the GSTIN's first 2 digits are the state
  async function save() {
    const r = await f.submit(`/api/admin/${storeSlug}/company`, f.values, 'PATCH')
    if (r) { toast.success('Address saved', 'New bills use it from now on.'); setEditing(false); router.refresh() }
  }
  return (
    <Card>
      <CardHeader title={<span className="inline-flex items-center gap-2"><Building2 className="size-4 text-zinc-400" /> Company on bills</span>}
        description={canEdit ? 'Shown on bills, the About us page and the store footer.' : 'Set by the platform team.'} />
      {!editing ? (
        <CardBody className="space-y-1 text-sm text-zinc-700">
          <p className="font-semibold text-zinc-900">{c.companyName}</p>
          {c.gstin && <p className="font-mono text-xs">GSTIN {c.gstin}</p>}
          <p>{c.address1}{c.address2 ? `, ${c.address2}` : ''}</p>
          <p>{c.city} {c.pincode}, {stateName(c.stateCode)}</p>
          {canEdit && <Button size="sm" variant="outline" icon={<MapPin className="size-4" />} className="mt-3" onClick={() => setEditing(true)}>Change address</Button>}
          <p className="flex items-start gap-1.5 pt-3 text-xs text-zinc-500"><Lock className="mt-0.5 size-3.5 shrink-0" /> Company name and GSTIN are set by the platform team. Ask them to change those.</p>
        </CardBody>
      ) : (
        <>
          <CardBody className="grid gap-3">
            <Input label="Address line 1" {...f.bind('address1')} required placeholder="Shop no., building, street" />
            <Input label="Address line 2 (optional)" {...f.bind('address2')} placeholder="Area, landmark" />
            <div className="grid grid-cols-2 gap-3">
              <Input label="City" {...f.bind('city')} required />
              <Input label="PIN code" {...f.bind('pincode')} required inputMode="numeric" maxLength={6} />
            </div>
            <Select label="State" {...f.bind('stateCode')} disabled={stateLocked} hint={stateLocked ? 'Fixed by your GSTIN. To move state, ask the platform team.' : undefined}>
              {STATES.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
            </Select>
            <p className="text-xs text-zinc-500">Old bills keep the address they were made with.</p>
          </CardBody>
          <div className="flex items-center justify-end gap-2 border-t border-zinc-100 px-5 py-3">
            {f.error && <p className="mr-auto text-sm text-rose-600">{f.error}</p>}
            <Button variant="outline" onClick={() => setEditing(false)} disabled={f.busy}>Cancel</Button>
            <Button loading={f.busy} onClick={save} disabled={!f.dirty}>Save address</Button>
          </div>
        </>
      )}
    </Card>
  )
}
