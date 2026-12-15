'use client'

import { useRouter } from 'next/navigation'
import { Check, Cloud, Database, Globe, LayoutGrid, Rows3 } from 'lucide-react'
import { LAYOUTS } from '@/lib/shared/theme'
import { useForm } from '@/lib/client/useForm'
import { useToast } from '@/components/ui/Toast'
import { Button } from '@/components/ui/Button'
import { Card, CardBody, CardHeader } from '@/components/ui/Card'
import { Input, Select } from '@/components/ui/Field'
import { cn } from '@/lib/shared/cn'
import { formatINR } from '@/lib/shared/money'
import { PERIOD_LABEL, type BillingPeriod } from '@/lib/shared/periods'
import { checkStoreSlug, slugify } from '@/lib/shared/text'

type Plan = { id: string; name: string; period: BillingPeriod; pricePaise: number; maxProducts: number }

export function NewStoreForm({ admins, plans, domain, today, adminId }: { admins: Array<{ id: string; label: string; status: string; full?: boolean }>; plans: Plan[]; domain: string; today: string; adminId?: string }) {
  const router = useRouter()
  const toast = useToast()
  const f = useForm({
    adminId: adminId ?? admins.find((a) => !a.full)?.id ?? '', name: '', slug: '', slugTouched: false, planId: plans[0]?.id ?? '', startDate: today,
    paid: true, mode: 'upi', reference: '', dueOn: today, storageMode: 'supabase' as 'supabase' | 'r2', storageQuotaGb: '1', layout: 'classic' as 'classic' | 'quick',
  })
  const v = f.values
  const slugError = v.slug ? checkStoreSlug(v.slug) : null
  const admin = admins.find((a) => a.id === v.adminId)

  async function save(e: React.FormEvent) {
    e.preventDefault()
    const r = await f.submit<{ id: string }>('/api/master/stores', {
      adminId: v.adminId, name: v.name, slug: v.slug, planId: v.planId, startDate: v.startDate,
      payment: v.paid ? { kind: 'paid', mode: v.mode, reference: v.reference } : { kind: 'due', dueOn: v.dueOn },
      storageMode: v.storageMode, storageQuotaGb: Number(v.storageQuotaGb) || 1, layout: v.layout,
    })
    if (r) { toast.success('Store created'); router.push(`/master/stores/${r.id}`) }
  }

  return (
    <form onSubmit={save} className="grid gap-6 xl:grid-cols-[1fr_360px]" noValidate>
      <div className="space-y-6">
        <Card>
          <CardHeader title="Store" />
          <CardBody className="grid gap-4 sm:grid-cols-2">
            <Select label="Admin" value={v.adminId} onChange={(e) => f.set('adminId', e.target.value)} error={f.errors.adminId} required fieldClassName="sm:col-span-2">
              {admins.map((a) => <option key={a.id} value={a.id} disabled={a.full}>{a.label}{a.full ? ' (store limit reached)' : a.status === 'invited' ? ' (invite pending)' : ''}</option>)}
            </Select>
            <Input label="Store name" value={v.name} error={f.errors.name} required placeholder="Shree Textiles"
              onChange={(e) => { const name = e.target.value; f.setValues((x) => ({ ...x, name, slug: x.slugTouched ? x.slug : slugify(name, 32) })) }} />
            <Input label="Store address" value={v.slug} error={f.errors.slug ?? slugError ?? undefined} required suffix={`.${domain}`} className="pr-36"
              onChange={(e) => f.setValues((x) => ({ ...x, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''), slugTouched: true }))}
              hint={v.slug && !slugError ? <span className="inline-flex items-center gap-1"><Globe className="size-3.5" /> {v.slug}.{domain}</span> : 'Letters, numbers and dashes'} />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Plan" description="Every plan has a product limit. The store can’t go over it." />
          <CardBody className="space-y-5">
            <div className="grid gap-3 sm:grid-cols-3" role="radiogroup">
              {plans.map((p) => (
                <button type="button" role="radio" aria-checked={v.planId === p.id} key={p.id} onClick={() => f.set('planId', p.id)}
                  className={cn('relative rounded-xl border p-4 text-left transition', v.planId === p.id ? 'border-indigo-500 bg-indigo-50/50 ring-4 ring-indigo-500/10' : 'border-zinc-200 hover:border-zinc-300')}>
                  {v.planId === p.id && <span className="absolute right-3 top-3 grid size-5 place-items-center rounded-full bg-indigo-600 text-white"><Check className="size-3" strokeWidth={3} /></span>}
                  <p className="text-sm font-semibold text-zinc-900">{p.name}</p>
                  <p className="mt-2 text-xl font-semibold tabular-nums">{formatINR(p.pricePaise, { decimals: false })}<span className="text-xs font-normal text-zinc-500"> / {PERIOD_LABEL[p.period].toLowerCase().replace('ly', '')}</span></p>
                  <p className="mt-1 text-xs text-zinc-500">Up to {p.maxProducts} products</p>
                </button>
              ))}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Input label="Start date" type="date" value={v.startDate} onChange={(e) => f.set('startDate', e.target.value)} error={f.errors.startDate} required />
              <Select label="Payment" value={v.paid ? 'paid' : 'due'} onChange={(e) => f.set('paid', e.target.value === 'paid')}>
                <option value="paid">Paid now</option><option value="due">To be paid later</option>
              </Select>
              {v.paid ? (
                <>
                  <Select label="Paid by" value={v.mode} onChange={(e) => f.set('mode', e.target.value)}>
                    <option value="upi">UPI</option><option value="bank">Bank transfer</option><option value="cash">Cash</option><option value="cheque">Cheque</option><option value="other">Other</option>
                  </Select>
                  <Input label="Reference" {...f.bind('reference')} placeholder="UTR / cheque no. (optional)" />
                </>
              ) : <Input label="Due on" type="date" value={v.dueOn} onChange={(e) => f.set('dueOn', e.target.value)} />}
            </div>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Store theme" description="How customers see and order. The store owner can change it later too." />
          <CardBody className="grid gap-3 sm:grid-cols-2">
            {LAYOUTS.map((l) => (
              <button type="button" key={l.key} onClick={() => f.set('layout', l.key)}
                className={cn('flex gap-3 rounded-xl border p-4 text-left transition', v.layout === l.key ? 'border-indigo-500 bg-indigo-50/50 ring-4 ring-indigo-500/10' : 'border-zinc-200 hover:border-zinc-300')}>
                <span className="text-indigo-600">{l.key === 'classic' ? <LayoutGrid className="size-5" /> : <Rows3 className="size-5" />}</span>
                <span><span className="block text-sm font-semibold">{l.name}</span><span className="mt-0.5 block text-xs text-zinc-500">{l.text}</span></span>
              </button>
            ))}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Photo storage" description="Paid storage uses the platform’s Cloudflare R2. Otherwise photos stay in the store’s own space with a hard limit." />
          <CardBody className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              {([['supabase', <Database key="d" className="size-5" />, 'Own storage', 'Free · 1 GB hard limit, uploads stop when full'], ['r2', <Cloud key="c" className="size-5" />, 'Platform R2 (paid)', 'You manage the space; set any limit']] as const).map(([key, icon, title, text]) => (
                <button type="button" key={key} onClick={() => f.setValues((x) => ({ ...x, storageMode: key, storageQuotaGb: key === 'supabase' ? '1' : x.storageQuotaGb === '1' ? '10' : x.storageQuotaGb }))}
                  className={cn('flex gap-3 rounded-xl border p-4 text-left transition', v.storageMode === key ? 'border-indigo-500 bg-indigo-50/50 ring-4 ring-indigo-500/10' : 'border-zinc-200 hover:border-zinc-300')}>
                  <span className="text-indigo-600">{icon}</span>
                  <span><span className="block text-sm font-semibold">{title}</span><span className="mt-0.5 block text-xs text-zinc-500">{text}</span></span>
                </button>
              ))}
            </div>
            {v.storageMode === 'r2' && <Input label="Storage limit" type="number" min={1} max={1000} value={v.storageQuotaGb} onChange={(e) => f.set('storageQuotaGb', e.target.value)} suffix="GB" className="max-w-40" />}
          </CardBody>
        </Card>
      </div>
      <div className="xl:sticky xl:top-20 xl:h-fit">
        <Card>
          <CardHeader title="Summary" />
          <CardBody className="space-y-3 text-sm">
            <Row k="Admin" v={admin?.label.split(' — ')[0] ?? '—'} />
            <Row k="Address" v={v.slug ? `${v.slug}.${domain}` : '—'} />
            <Row k="Plan" v={plans.find((p) => p.id === v.planId)?.name ?? '—'} />
            <Row k="Products allowed" v={String(plans.find((p) => p.id === v.planId)?.maxProducts ?? '—')} />
            <Row k="Storage" v={v.storageMode === 'r2' ? `R2 · ${v.storageQuotaGb} GB` : 'Own · 1 GB'} />
            {admin?.status === 'invited' && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">The store stays in draft until the admin accepts the invite.</p>}
            {f.error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700" role="alert">{f.error}</p>}
            <Button type="submit" full loading={f.busy} disabled={!!slugError || !v.name}>Create store</Button>
          </CardBody>
        </Card>
      </div>
    </form>
  )
}

const Row = ({ k, v }: { k: string; v: string }) => <div className="flex justify-between gap-3"><span className="text-zinc-500">{k}</span><span className="truncate font-medium text-zinc-900">{v}</span></div>
