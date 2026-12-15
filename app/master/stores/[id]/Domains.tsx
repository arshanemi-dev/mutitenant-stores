'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Copy, ExternalLink, Globe, Plus, RefreshCw, Star, Trash2 } from 'lucide-react'
import { api, errorText, fieldErrors } from '@/lib/client/api'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Field'
import { Badge, type Tone } from '@/components/ui/Badge'
import { Modal } from '@/components/ui/Modal'
import { useToast } from '@/components/ui/Toast'
import { cn } from '@/lib/shared/cn'

type Rec = { type: string; name: string; value: string; why: string }
export type DomainView = {
  id: string; host: string; kind: 'subdomain' | 'custom'; status: string; isPrimary: boolean
  records: Rec[]; mode: 'vercel' | 'manual' | null; lastError: string | null; lastChecked: string | null
}

const STATUS: Record<string, [Tone, string]> = {
  active: ['green', 'Working'], pending: ['amber', 'Waiting for DNS'], verifying: ['amber', 'Waiting for DNS'], error: ['red', 'Stopped working'],
}

/**
 * Store domains. Used by the master (Stores → store) and by the store owner (Settings → Domains):
 * pass apiUrl + seller for the owner's panel; platformRoot names the domain only the master can change.
 */
export function Domains({ storeId, domains, vercelAuto, apiUrl, seller = false, platformRoot }: {
  storeId: string; domains: DomainView[]; vercelAuto: boolean; apiUrl?: string; seller?: boolean; platformRoot?: string
}) {
  const url = apiUrl ?? `/api/master/stores/${storeId}/domains`
  const locked = (h: string) => seller && !!platformRoot && (h === platformRoot || h === `www.${platformRoot}`)
  const router = useRouter()
  const toast = useToast()
  const [host, setHost] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState('')
  const [remove, setRemove] = useState<DomainView | null>(null)
  const [open, setOpen] = useState<string | null>(() => domains.find((d) => d.kind === 'custom' && d.status !== 'active')?.id ?? null)

  async function call(key: string, fn: () => Promise<unknown>, done?: string) {
    setBusy(key)
    try { await fn(); if (done) toast.success(done); router.refresh(); return true }
    catch (e) { toast.error('Could not do that', errorText(e)); return false }
    finally { setBusy('') }
  }
  async function add(e: React.FormEvent) {
    e.preventDefault()
    setErr(''); setBusy('add')
    try {
      const r = await api<{ domain: { id: string; status: string } }>(url, { body: { host } })
      setHost(''); setOpen(r.domain.id)
      toast.success(r.domain.status === 'active' ? 'Domain added and working' : 'Domain added', r.domain.status === 'active' ? undefined : 'Now add the DNS record shown below.')
      router.refresh()
    } catch (e2) { setErr(fieldErrors(e2).host ?? errorText(e2)) } finally { setBusy('') }
  }
  const act = (d: DomainView, action: 'check' | 'primary' | 'remove', done?: string) =>
    call(`${action}:${d.id}`, () => api(url, { method: 'PATCH', body: { domainId: d.id, action } }), done)
  const copy = (v: string) => navigator.clipboard.writeText(v).then(() => toast.success('Copied'), () => undefined)

  return (
    <div>
      <ul className="divide-y divide-zinc-100">
        {domains.map((d) => {
          const [tone, label] = d.kind === 'subdomain' ? (['green', 'Working'] as [Tone, string]) : STATUS[d.status] ?? ['gray', d.status]
          const showRecords = d.kind === 'custom' && open === d.id
          return (
            <li key={d.id} className="px-5 py-3.5">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <Globe className="size-4 shrink-0 text-zinc-400" />
                <a href={`https://${d.host}`} target="_blank" rel="noopener" className="inline-flex min-w-0 items-center gap-1 truncate text-sm font-medium text-zinc-900 hover:underline">{d.host}<ExternalLink className="size-3 text-zinc-400" /></a>
                {d.kind === 'subdomain' && <span className="text-xs text-zinc-500">platform address</span>}
                <span className="ml-auto flex flex-wrap items-center gap-1.5">
                  {d.isPrimary && <Badge tone="indigo">Main address</Badge>}
                  <Badge tone={tone} dot>{label}</Badge>
                </span>
              </div>
              {d.kind === 'custom' && (
                <div className="mt-2 flex flex-wrap items-center gap-1.5 pl-7">
                  <Button size="xs" variant="outline" icon={<RefreshCw className="size-3.5" />} loading={busy === `check:${d.id}`} onClick={() => act(d, 'check')}>Check now</Button>
                  {d.status === 'active' && !d.isPrimary && <Button size="xs" variant="outline" icon={<Star className="size-3.5" />} loading={busy === `primary:${d.id}`} onClick={() => act(d, 'primary', 'Main address changed')}>Make main</Button>}
                  <Button size="xs" variant="ghost" onClick={() => setOpen(showRecords ? null : d.id)}>{showRecords ? 'Hide DNS' : 'DNS settings'}</Button>
                  {!locked(d.host) && <Button size="xs" variant="ghost" className="text-zinc-500 hover:text-rose-600" icon={<Trash2 className="size-3.5" />} onClick={() => setRemove(d)}>Remove</Button>}
                  {locked(d.host) && <span className="text-xs text-zinc-400">set by the platform</span>}
                  {d.lastChecked && <span className="text-xs text-zinc-400">checked {new Date(d.lastChecked).toLocaleString('en-IN', { dateStyle: 'short', timeStyle: 'short' })}</span>}
                </div>
              )}
              {d.kind === 'custom' && d.lastError && d.status !== 'active' && <p className="mt-2 pl-7 text-xs font-medium text-amber-700">{d.lastError}</p>}
              {showRecords && (
                <div className="mt-3 ml-7 rounded-lg border border-zinc-200 bg-zinc-50 p-3">
                  <p className="text-xs text-zinc-600">{seller ? 'Add this at your domain company' : 'The seller adds this at their domain company'} (GoDaddy, Hostinger, Cloudflare…) → <b>DNS</b>{seller ? <>. Then click <b>Check now</b></> : null}. It usually works within 5–30 minutes; we check every hour by ourselves.</p>
                  <div className="mt-2 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="text-zinc-500"><tr><th className="py-1 pr-3 font-medium">Type</th><th className="py-1 pr-3 font-medium">Name / Host</th><th className="py-1 pr-3 font-medium">Value / Points to</th><th /></tr></thead>
                      <tbody className="font-mono text-zinc-800">
                        {d.records.map((r, i) => (
                          <tr key={i} className="border-t border-zinc-200 align-top">
                            <td className="py-1.5 pr-3 font-semibold">{r.type}</td>
                            <td className="py-1.5 pr-3 break-all">{r.name}</td>
                            <td className="py-1.5 pr-3 break-all">{r.value}<span className="mt-0.5 block font-sans text-[11px] text-zinc-500">{r.why}</span></td>
                            <td className="py-1.5"><button type="button" onClick={() => copy(r.value)} className="text-zinc-400 hover:text-zinc-700" aria-label="Copy value"><Copy className="size-3.5" /></button></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {d.mode === 'manual' && (seller
                    ? <p className="mt-2 text-xs text-zinc-500">The platform team also connects <b>{d.host}</b> on their side. If it stays yellow for a day, contact them.</p>
                    : <p className="mt-2 text-xs text-amber-700">Also add <b>{d.host}</b> in Vercel → Project → Settings → Domains (no Vercel token is set, so this isn’t done for you).</p>)}
                </div>
              )}
            </li>
          )
        })}
      </ul>
      <form onSubmit={add} className="flex items-start gap-2 border-t border-zinc-100 px-5 py-4" noValidate>
        <Input value={host} onChange={(e) => { setHost(e.target.value); setErr('') }} placeholder={seller ? 'shop.yourbrand.com' : 'shop.sellerbrand.com'} aria-label={seller ? 'Your own domain' : 'Seller\'s own domain'} error={err} fieldClassName="flex-1" autoComplete="off" spellCheck={false} />
        <Button type="submit" icon={<Plus className="size-4" />} loading={busy === 'add'} disabled={host.trim().length < 4}>Add domain</Button>
      </form>
      <p className={cn('px-5 pb-4 -mt-2 text-xs', vercelAuto || seller ? 'text-zinc-500' : 'text-amber-700')}>
        {seller ? 'Free HTTPS (the lock icon) is set up for you once the DNS record works.' : vercelAuto ? 'Domains are added to Vercel for you, with free HTTPS.' : 'Tip: set VERCEL_API_TOKEN and VERCEL_PROJECT_ID to add domains to Vercel automatically.'}
      </p>
      <Modal open={!!remove} onClose={() => setRemove(null)} title="Remove this domain?" size="sm"
        footer={<><Button variant="outline" onClick={() => setRemove(null)}>Cancel</Button><Button variant="danger" loading={busy === `remove:${remove?.id}`} onClick={async () => { if (remove && (await act(remove, 'remove', 'Domain removed'))) setRemove(null) }}>Remove</Button></>}>
        <p className="text-sm text-zinc-600"><b>{remove?.host}</b> stops opening the store. The platform address keeps working{remove?.isPrimary ? ' and becomes the main address again' : ''}.</p>
      </Modal>
    </div>
  )
}
