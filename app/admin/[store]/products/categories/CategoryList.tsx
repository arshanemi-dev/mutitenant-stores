'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowDown, ArrowUp, Check, Pencil, Plus, Tags, Trash2, X } from 'lucide-react'
import { api, errorText } from '@/lib/client/api'
import { Card, EmptyState } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { inputClass } from '@/components/ui/Field'
import { useToast } from '@/components/ui/Toast'

type Row = { id: string; name: string; products: number }

/** Add, rename, reorder (up/down) and delete categories. Deleting keeps the products. */
export function CategoryList({ storeSlug, initial, max }: { storeSlug: string; initial: Row[]; max: number }) {
  const toast = useToast()
  const router = useRouter()
  const base = `/api/admin/${storeSlug}/categories`
  const [rows, setRows] = useState(initial)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null)
  const [removing, setRemoving] = useState<Row | null>(null)
  const clean = (s: string) => s.trim().replace(/\s+/g, ' ')

  async function add(e: React.FormEvent) {
    e.preventDefault()
    const n = clean(name)
    if (!n) return
    setBusy('add')
    try {
      const r = await api<{ category: { id: string; name: string } }>(base, { body: { name: n } })
      if (!rows.some((x) => x.id === r.category.id)) setRows([...rows, { ...r.category, products: 0 }])
      setName(''); router.refresh()
    } catch (err) { toast.error('Could not add', errorText(err)) } finally { setBusy(null) }
  }

  async function rename() {
    if (!editing) return
    const n = clean(editing.name)
    if (!n) return
    setBusy(editing.id)
    try {
      await api(`${base}/${editing.id}`, { method: 'PATCH', body: { name: n } })
      setRows(rows.map((r) => (r.id === editing.id ? { ...r, name: n } : r))); setEditing(null)
    } catch (err) { toast.error('Could not rename', errorText(err)) } finally { setBusy(null) }
  }

  async function move(i: number, d: -1 | 1) {
    const j = i + d
    if (j < 0 || j >= rows.length) return
    const next = [...rows];
    [next[i], next[j]] = [next[j], next[i]]
    const before = rows
    setRows(next)
    try { await api(base, { method: 'PATCH', body: { ids: next.map((r) => r.id) } }) } catch (err) { setRows(before); toast.error('Could not change the order', errorText(err)) }
  }

  async function remove() {
    if (!removing) return
    setBusy(removing.id)
    try {
      await api(`${base}/${removing.id}`, { method: 'DELETE' })
      setRows(rows.filter((r) => r.id !== removing.id)); toast.success('Category deleted'); setRemoving(null)
    } catch (err) { toast.error('Could not delete', errorText(err)) } finally { setBusy(null) }
  }

  return (
    <Card>
      <form onSubmit={add} className="flex gap-2 border-b border-zinc-100 p-4">
        <input value={name} onChange={(e) => setName(e.target.value.slice(0, 40))} placeholder="New category, e.g. Silk sarees" aria-label="New category name"
          className={inputClass(false, 'flex-1')} disabled={rows.length >= max} />
        <Button type="submit" icon={<Plus className="size-4" />} loading={busy === 'add'} disabled={!clean(name) || rows.length >= max}>Add</Button>
      </form>
      {rows.length === 0 ? (
        <EmptyState icon={<Tags className="size-5" />} title="No categories yet" description="Add one above, then pick categories on each product." />
      ) : (
        <ul className="divide-y divide-zinc-100">
          {rows.map((r, i) => (
            <li key={r.id} className="flex items-center gap-3 px-4 py-2.5">
              <div className="flex flex-col">
                <button type="button" aria-label={`Move ${r.name} up`} disabled={i === 0} onClick={() => move(i, -1)} className="rounded p-0.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 disabled:opacity-30"><ArrowUp className="size-3.5" /></button>
                <button type="button" aria-label={`Move ${r.name} down`} disabled={i === rows.length - 1} onClick={() => move(i, 1)} className="rounded p-0.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 disabled:opacity-30"><ArrowDown className="size-3.5" /></button>
              </div>
              {editing?.id === r.id ? (
                <form className="flex flex-1 items-center gap-2" onSubmit={(e) => { e.preventDefault(); rename() }}>
                  <input autoFocus value={editing.name} onChange={(e) => setEditing({ id: r.id, name: e.target.value.slice(0, 40) })} aria-label="Category name"
                    onKeyDown={(e) => { if (e.key === 'Escape') setEditing(null) }} className={inputClass(false, 'h-9 flex-1')} />
                  <Button size="sm" type="submit" loading={busy === r.id} icon={<Check className="size-4" />}>Save</Button>
                  <Button size="sm" variant="ghost" type="button" onClick={() => setEditing(null)} icon={<X className="size-4" />}>Cancel</Button>
                </form>
              ) : (
                <>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-zinc-900">{r.name}</p>
                    <p className="text-xs text-zinc-500">{r.products === 1 ? '1 product' : `${r.products} products`}</p>
                  </div>
                  <Button size="sm" variant="ghost" icon={<Pencil className="size-4" />} onClick={() => setEditing({ id: r.id, name: r.name })}>Rename</Button>
                  <Button size="sm" variant="ghost" className="text-rose-600 hover:bg-rose-50" icon={<Trash2 className="size-4" />} onClick={() => setRemoving(r)}>Delete</Button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      <Modal open={!!removing} onClose={() => !busy && setRemoving(null)} size="sm" title={`Delete “${removing?.name ?? ''}”?`}
        description="The products stay in your store."
        footer={<>
          <Button variant="outline" disabled={!!busy} onClick={() => setRemoving(null)}>Cancel</Button>
          <Button variant="danger" loading={!!busy} icon={<Trash2 className="size-4" />} onClick={remove}>Delete category</Button>
        </>}>
        <p className="text-sm text-zinc-600">{removing?.products ? `${removing.products} product${removing.products === 1 ? '' : 's'} will no longer show under this category.` : 'No products use this category.'}</p>
      </Modal>
    </Card>
  )
}
