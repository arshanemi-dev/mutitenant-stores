'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Archive, ArchiveRestore, ImageOff } from 'lucide-react'
import { api, errorText } from '@/lib/client/api'
import { formatINR } from '@/lib/shared/money'
import { formatDate } from '@/lib/shared/text'
import { Badge, StatusBadge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { useToast } from '@/components/ui/Toast'
import { Table, Td, Th, Tr } from '@/components/ui/Table'
import { DeleteProducts } from './DeleteProducts'

type Row = { id: string; sku: string; title: string; status: string; archivedReason: string | null; thumb: string | null; stock: number; variants: number; priceMin: number; priceMax: number; colors: string[]; lowStockAt: number; updatedAt: string }

export function ProductTable({ storeSlug, rows }: { storeSlug: string; rows: Row[] }) {
  const router = useRouter()
  const toast = useToast()
  const [sel, setSel] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const all = sel.length === rows.length && rows.length > 0
  const archived = rows.filter((r) => sel.includes(r.id)).every((r) => r.status === 'archived')
  async function bulk(action: 'archive' | 'restore') {
    setBusy(true)
    try {
      const r = await api<{ changed: number; skipped: number }>(`/api/admin/${storeSlug}/products/bulk`, { body: { action, ids: sel } })
      toast.success(action === 'archive' ? `${r.changed} archived` : `${r.changed} restored`, r.skipped ? `${r.skipped} could not be restored: the plan limit is reached.` : undefined)
      setSel([]); router.refresh()
    } catch (e) { toast.error('Could not update', errorText(e)) } finally { setBusy(false) }
  }
  return (
    <>
      {sel.length > 0 && (
        <div className="flex items-center justify-between gap-3 border-b border-indigo-100 bg-indigo-50/60 px-5 py-2.5 text-sm">
          <span className="font-medium text-indigo-900">{sel.length} selected</span>
          <div className="flex gap-2">
            {archived
              ? <Button size="sm" variant="outline" loading={busy} icon={<ArchiveRestore className="size-4" />} onClick={() => bulk('restore')}>Restore</Button>
              : <Button size="sm" variant="outline" loading={busy} icon={<Archive className="size-4" />} onClick={() => bulk('archive')}>Archive</Button>}
            <DeleteProducts storeSlug={storeSlug} ids={sel} names={rows.filter((r) => sel.includes(r.id)).map((r) => `${r.title} (${r.sku})`)}
              onArchive={archived ? undefined : () => bulk('archive')} onDone={() => { setSel([]); router.refresh() }} />
            <Button size="sm" variant="ghost" onClick={() => setSel([])}>Clear</Button>
          </div>
        </div>
      )}
      <Table>
        <thead><tr>
          <Th className="w-10"><input type="checkbox" aria-label="Select all" checked={all} onChange={() => setSel(all ? [] : rows.map((r) => r.id))} className="size-4 rounded border-zinc-300 accent-indigo-600" /></Th>
          <Th>Product</Th><Th>Options</Th><Th align="right">Price</Th><Th align="right">Stock</Th><Th>Status</Th><Th>Updated</Th>
        </tr></thead>
        <tbody>
          {rows.map((r) => (
            <Tr key={r.id} className={sel.includes(r.id) ? 'bg-indigo-50/40' : undefined}>
              <Td><input type="checkbox" aria-label={`Select ${r.title}`} checked={sel.includes(r.id)} onChange={() => setSel((s) => (s.includes(r.id) ? s.filter((x) => x !== r.id) : [...s, r.id]))} className="size-4 rounded border-zinc-300 accent-indigo-600" /></Td>
              <Td>
                <Link href={`/admin/${storeSlug}/products/${r.id}`} className="flex items-center gap-3">
                  {r.thumb ? <img src={r.thumb} alt="" className="size-12 rounded-lg bg-zinc-100 object-cover ring-1 ring-zinc-200" loading="lazy" /> : <span className="grid size-12 place-items-center rounded-lg bg-zinc-100 text-zinc-400"><ImageOff className="size-4" /></span>}
                  <span className="min-w-0">
                    <span className="block max-w-xs truncate font-medium text-zinc-900 hover:underline">{r.title}</span>
                    <span className="font-mono text-xs text-zinc-500">{r.sku}</span>
                  </span>
                </Link>
              </Td>
              <Td>
                <div className="flex items-center gap-2">
                  {r.colors.length > 0 && <span className="flex -space-x-1">{r.colors.slice(0, 5).map((c, i) => <span key={i} className="size-4 rounded-full ring-2 ring-white" style={{ background: c }} />)}</span>}
                  <span className="text-xs text-zinc-500">{r.variants ? `${r.variants} items` : 'Simple'}</span>
                </div>
              </Td>
              <Td align="right" className="font-medium text-zinc-900">{r.priceMin === r.priceMax ? formatINR(r.priceMin) : `${formatINR(r.priceMin, { decimals: false })} – ${formatINR(r.priceMax, { decimals: false })}`}</Td>
              <Td align="right">{r.variants ? <span className={r.stock <= r.lowStockAt ? 'font-semibold text-amber-700' : ''}>{r.stock}</span> : <span className="text-zinc-400">—</span>}</Td>
              <Td>{r.status === 'archived' && r.archivedReason === 'plan_limit' ? <Badge tone="amber" dot>Over plan limit</Badge> : <StatusBadge status={r.status === 'active' ? 'active' : r.status} />}</Td>
              <Td className="whitespace-nowrap text-zinc-500">{formatDate(r.updatedAt)}</Td>
            </Tr>
          ))}
        </tbody>
      </Table>
    </>
  )
}
