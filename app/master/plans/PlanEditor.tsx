'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Pencil, Plus } from 'lucide-react'
import { useForm } from '@/lib/client/useForm'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { Input, Select, Textarea } from '@/components/ui/Field'
import { Switch } from '@/components/ui/Switch'
import { useToast } from '@/components/ui/Toast'
import { toPaise } from '@/lib/shared/money'

type PlanValues = { id?: string; name: string; code: string; billingPeriod: 'monthly' | 'quarterly' | 'half_yearly' | 'yearly' | 'three_years'; price: string; priceIncludesGst: boolean; maxProducts: string; isPublic: boolean; features: string; archived: boolean }
const DEFAULT_LIMIT = { monthly: '30', quarterly: '50', half_yearly: '75', yearly: '100', three_years: '150' }

export function PlanEditor({ plan }: { plan?: PlanValues }) {
  const router = useRouter()
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const f = useForm<PlanValues>(plan ?? { name: '', code: '', billingPeriod: 'monthly', price: '', priceIncludesGst: false, maxProducts: '30', isPublic: true, features: '', archived: false })
  const v = f.values
  async function save() {
    const payload = {
      name: v.name, code: v.code || v.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), billingPeriod: v.billingPeriod, pricePaise: toPaise(v.price) ?? -1,
      priceIncludesGst: v.priceIncludesGst, maxProducts: Number(v.maxProducts), isPublic: v.isPublic, features: v.features.split('\n').map((x) => x.trim()).filter(Boolean),
      ...(plan ? { archived: v.archived } : {}),
    }
    const r = await f.submit(plan ? `/api/master/plans/${plan.id}` : '/api/master/plans', payload, plan ? 'PATCH' : 'POST')
    if (r) { toast.success(plan ? 'Plan saved' : 'Plan created'); setOpen(false); router.refresh() }
  }
  return (
    <>
      {plan ? <Button full variant="outline" icon={<Pencil className="size-4" />} onClick={() => setOpen(true)}>Edit plan</Button> : <Button icon={<Plus className="size-4" />} onClick={() => setOpen(true)}>New plan</Button>}
      <Modal open={open} onClose={() => setOpen(false)} title={plan ? `Edit ${plan.name}` : 'New plan'} description={plan ? 'Stores on this plan keep their current price and limit until renewal.' : undefined}
        footer={<><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button loading={f.busy} onClick={save}>{plan ? 'Save plan' : 'Create plan'}</Button></>}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Name" {...f.bind('name')} required placeholder="Monthly" />
          <Input label="Code" {...f.bind('code')} hint="Short id, e.g. monthly-2027" placeholder="monthly" />
          <Select label="Period" value={v.billingPeriod} onChange={(e) => { const p = e.target.value as PlanValues['billingPeriod']; f.setValues((x) => ({ ...x, billingPeriod: p, maxProducts: plan ? x.maxProducts : DEFAULT_LIMIT[p] })) }} error={f.errors.billingPeriod}>
            <option value="monthly">Monthly (1 month)</option><option value="quarterly">Quarterly (3 months)</option><option value="half_yearly">Half-yearly (6 months)</option><option value="yearly">Yearly (12 months)</option><option value="three_years">3 years (36 months)</option>
          </Select>
          <Input label="Price" prefix="₹" inputMode="decimal" {...f.bind('price')} error={f.errors.pricePaise} required />
          <Input label="Product limit" type="number" min={1} {...f.bind('maxProducts')} error={f.errors.maxProducts} required hint="Products live at the same time" />
          <div className="flex flex-col justify-end gap-3 pb-1">
            <Switch size="sm" checked={v.priceIncludesGst} onChange={(x) => f.set('priceIncludesGst', x)} label="Price includes GST" />
          </div>
          <Textarea label="Features (one per line)" rows={3} value={v.features} onChange={(e) => f.set("features", e.target.value)} fieldClassName="sm:col-span-2" />
          <div className="space-y-3 sm:col-span-2">
            <Switch checked={v.isPublic} onChange={(x) => f.set('isPublic', x)} label="Show to admins" description="Hidden plans can still be given by you." />
            {plan && <Switch checked={v.archived} onChange={(x) => f.set('archived', x)} label="Archive plan" description="Can’t be picked for new stores or renewals. Running stores are not affected." />}
          </div>
          {f.error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700 sm:col-span-2">{f.error}</p>}
        </div>
      </Modal>
    </>
  )
}
