'use client'

import { useState } from 'react'
import { Copy, X } from 'lucide-react'
import { api, errorText } from '@/lib/client/api'
import { Card, CardBody } from '@/components/ui/Card'
import { Select } from '@/components/ui/Field'
import { Spinner } from '@/components/ui/Spinner'
import { useToast } from '@/components/ui/Toast'
import { ProductEditor, type CopyPhotos, type EditorInitial } from '../ProductEditor'

type Source = { id: string; title: string; sku: string; status: string }

/**
 * New product, optionally started as a copy of an existing one: pick a product and every field,
 * option, price, stock and photo is filled in. Nothing is saved until "Create product"; the seller
 * changes what differs (a new SKU is always needed). Photos are reused, not uploaded again.
 */
export function NewProductForm({ storeSlug, blank, sources, categories }: { storeSlug: string; blank: EditorInitial; sources: Source[]; categories: Array<{ id: string; name: string }> }) {
  const toast = useToast()
  const [picked, setPicked] = useState('')
  const [loading, setLoading] = useState(false)
  const [copy, setCopy] = useState<{ key: string; initial: EditorInitial; photos: CopyPhotos; title: string } | null>(null)

  async function pick(id: string) {
    setPicked(id)
    if (!id) { setCopy(null); return }
    setLoading(true)
    try {
      const src = await api<EditorInitial>(`/api/admin/${storeSlug}/products/${id}`)
      // Options get fresh IDs (an ID belongs to one product); item SKUs are made again from the new SKU.
      const ids = new Map(src.nodes.map((n) => [n.id, crypto.randomUUID()]))
      const nodes = src.nodes.map((n) => ({ ...n, id: ids.get(n.id)!, parentId: n.parentId ? ids.get(n.parentId) ?? null : null, sku: null }))
      const to = (gallery: string) => (gallery === src.id ? 'product' : ids.get(gallery) ?? '')
      const galleries = [...new Set(src.images.map((i) => i.galleryId))].map((from) => ({ from, to: to(from) })).filter((g) => g.to)
      setCopy({
        key: `${id}:${Date.now()}`,
        title: src.title,
        photos: { fromProductId: id, galleries },
        initial: { ...src, id: null, updatedAt: null, status: 'draft', sku: '', nodes, images: src.images.map((i) => ({ ...i, galleryId: to(i.galleryId) })) },
      })
      toast.success('Details copied', 'Enter a new SKU, change what is different, then create the product.')
    } catch (e) {
      setPicked(copy ? picked : '')
      toast.error('Could not copy this product', errorText(e))
    } finally { setLoading(false) }
  }

  return (
    <>
      {sources.length > 0 && (
        <Card className="mb-6">
          <CardBody className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <span className="hidden size-10 shrink-0 place-items-center rounded-xl bg-indigo-50 text-indigo-600 sm:grid"><Copy className="size-5" /></span>
            <Select label="Copy from an existing product" value={picked} onChange={(e) => pick(e.target.value)} disabled={loading} fieldClassName="flex-1"
              hint={copy ? `Copied from “${copy.title}”: details, options, prices, stock and photos. Enter a new SKU and change what you need.` : 'Optional. Fills in everything from that product, including its photos — you only change what is different.'}>
              <option value="">Start from scratch</option>
              {sources.map((s) => <option key={s.id} value={s.id}>{s.title} · {s.sku}{s.status === 'active' ? '' : ` (${s.status})`}</option>)}
            </Select>
            {loading ? <Spinner className="mb-3 size-5" /> : copy && (
              <button type="button" onClick={() => pick('')} className="mb-2.5 inline-flex items-center gap-1 text-sm font-medium text-zinc-500 hover:text-zinc-900"><X className="size-4" /> Clear</button>
            )}
          </CardBody>
        </Card>
      )}
      <ProductEditor key={copy?.key ?? 'blank'} storeSlug={storeSlug} initial={copy?.initial ?? blank} copyPhotos={copy?.photos} categories={categories} />
    </>
  )
}
