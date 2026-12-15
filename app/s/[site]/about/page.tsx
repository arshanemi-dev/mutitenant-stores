import { notFound } from 'next/navigation'
import { BadgeCheck, Building2, Mail, MapPin, MessageCircle } from 'lucide-react'
import { getStorefront } from '@/lib/server/repos/stores'
import { stateName } from '@/lib/shared/gstin'

export const metadata = { title: 'About us' }

export default async function About({ params }: { params: Promise<{ site: string }> }) {
  const sf = await getStorefront(decodeURIComponent((await params).site))
  if (!sf) notFound()
  const c = sf.company
  const p = sf.settings.profile
  const wa = p.contactWhatsapp || c.mobile
  const email = p.contactEmail || c.email
  const rows: Array<[string, React.ReactNode]> = [
    ['Company', c.companyName],
    ...(c.gstin ? [['GSTIN', <span key="g" className="font-mono">{c.gstin}</span>] as [string, React.ReactNode]] : []),
    ...(c.pan ? [['PAN', <span key="p" className="font-mono">{c.pan}</span>] as [string, React.ReactNode]] : []),
    ['Address', [c.address1, c.address2, `${c.city} - ${c.pincode}`, `${stateName(c.stateCode)} (${c.stateCode})`].filter(Boolean).join(', ')],
    ['Contact person', c.contactName],
  ]
  return (
    <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
      <div className="flex items-center gap-4">
        <span className="grid size-14 place-items-center rounded-st-lg bg-st-primary/10 text-st-primary"><Building2 className="size-7" /></span>
        <div><h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{c.companyName}</h1>{c.gstin && <p className="mt-1 inline-flex items-center gap-1.5 text-sm text-emerald-600"><BadgeCheck className="size-4" /> GST registered</p>}</div>
      </div>
      {p.about && <p className="mt-8 whitespace-pre-line text-[15px] leading-relaxed text-st-muted">{p.about}</p>}
      <dl className="mt-8 divide-y divide-st-border overflow-hidden rounded-st-lg border border-st-border bg-st-card">
        {rows.map(([k, v]) => <div key={k} className="grid gap-1 px-5 py-4 sm:grid-cols-[180px_1fr]"><dt className="text-sm text-st-muted">{k}</dt><dd className="text-sm font-medium">{v}</dd></div>)}
      </dl>
      <div className="mt-6 grid gap-3 sm:grid-cols-3">
        {wa && <a href={`https://wa.me/${wa.replace(/\D/g, '')}`} target="_blank" rel="noopener" className="flex items-center gap-3 rounded-st-lg border border-st-border bg-st-card p-4 hover:border-st-primary"><MessageCircle className="size-5 text-[#25D366]" /><span><span className="block text-xs text-st-muted">WhatsApp</span><span className="text-sm font-medium">{wa}</span></span></a>}
        {email && <a href={`mailto:${email}`} className="flex items-center gap-3 rounded-st-lg border border-st-border bg-st-card p-4 hover:border-st-primary"><Mail className="size-5 text-st-primary" /><span className="min-w-0"><span className="block text-xs text-st-muted">Email</span><span className="block truncate text-sm font-medium">{email}</span></span></a>}
        <div className="flex items-center gap-3 rounded-st-lg border border-st-border bg-st-card p-4"><MapPin className="size-5 text-st-primary" /><span><span className="block text-xs text-st-muted">City</span><span className="text-sm font-medium">{c.city}, {stateName(c.stateCode)}</span></span></div>
      </div>
    </div>
  )
}
