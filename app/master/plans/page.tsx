import { Check, Package } from 'lucide-react'
import { getDb } from '@/lib/server/db'
import { planStats } from '@/lib/server/repos/platform'
import { formatINR } from '@/lib/shared/money'
import { PERIOD_LABEL, perMonthPaise } from '@/lib/shared/periods'
import { Card, PageHeader } from '@/components/ui/Card'
import { Badge } from '@/components/ui/Badge'
import { PlanEditor } from './PlanEditor'

export const metadata = { title: 'Plans' }

export default async function PlansPage() {
  const plans = await planStats(await getDb())
  return (
    <>
      <PageHeader title="Plans" description="Fixed price per period, and a product limit on every plan. Price changes apply at the next renewal; running plans keep what they were bought with."
        actions={<PlanEditor />} />
      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
        {plans.map((p: any) => (
          <Card key={p.id} className={`relative flex flex-col p-6 ${p.archived_at ? 'opacity-60' : ''}`}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-indigo-600">{PERIOD_LABEL[p.billing_period as keyof typeof PERIOD_LABEL]}</p>
                <h3 className="mt-1 text-lg font-semibold text-zinc-900">{p.name}</h3>
              </div>
              <div className="flex gap-1.5">
                {p.archived_at ? <Badge>Archived</Badge> : !p.is_public && <Badge tone="amber">Hidden</Badge>}
                <Badge tone="indigo">{p.running} live</Badge>
              </div>
            </div>
            <p className="mt-5 flex items-baseline gap-1.5">
              <span className="text-3xl font-semibold tracking-tight tabular-nums">{formatINR(Number(p.price_paise), { decimals: false })}</span>
              <span className="text-sm text-zinc-500">{p.price_includes_gst ? 'incl. GST' : '+ GST'}</span>
            </p>
            {p.period_months > 1 && <p className="text-xs text-zinc-500">{formatINR(perMonthPaise(Number(p.price_paise), p.period_months), { decimals: false })} per month</p>}
            <div className="mt-5 flex items-center gap-2 rounded-xl bg-zinc-50 px-3 py-2.5 text-sm">
              <Package className="size-4 text-zinc-500" /> <b className="tabular-nums">{p.max_products}</b> products live at a time
            </div>
            <ul className="mt-4 flex-1 space-y-2">
              {(p.features ?? []).map((f: string) => <li key={f} className="flex gap-2 text-sm text-zinc-600"><Check className="mt-0.5 size-4 shrink-0 text-emerald-500" />{f}</li>)}
            </ul>
            <div className="mt-6"><PlanEditor plan={{ id: p.id, name: p.name, code: p.code, billingPeriod: p.billing_period, price: String(Number(p.price_paise) / 100), priceIncludesGst: p.price_includes_gst, maxProducts: String(p.max_products), isPublic: p.is_public, features: (p.features ?? []).join('\n'), archived: !!p.archived_at }} /></div>
          </Card>
        ))}
      </div>
    </>
  )
}
