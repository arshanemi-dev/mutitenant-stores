'use client'

import { useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Archive, ArchiveRestore, Eye, Save } from 'lucide-react'
import { api, errorText, fieldErrors } from '@/lib/client/api'
import { cn } from '@/lib/shared/cn'
import { formatINR, paiseToInput, toPaise } from '@/lib/shared/money'
import { priceRange, leafNodes, type TreeNode } from '@/lib/shared/priceTree'
import { htmlToText, textToHtml } from '@/lib/shared/richText'
import { GST_RATES } from '@/lib/shared/gst'
import { Button } from '@/components/ui/Button'
import { Card, CardBody, CardHeader } from '@/components/ui/Card'
import { Input, Select, Textarea } from '@/components/ui/Field'
import { Switch } from '@/components/ui/Switch'
import { useToast } from '@/components/ui/Toast'
import { fillSkus, VariantEditor, type Level } from './VariantEditor'
import { DeleteProducts } from './DeleteProducts'
import { CategoryPicker, type CategoryOpt } from './CategoryPicker'
import type { GalleryImage, PendingPhoto } from './ColorGallery'
import { uploadPhoto } from '@/lib/client/upload'

export type EditorInitial = {
  id: string | null; updatedAt: string | null; status: 'draft' | 'active' | 'archived'
  sku: string; title: string; descriptionHtml: string; gstRate: number; hsn: string; unit: string; minOrderQty: number
  basePricePaise: number | null; mrpPaise: number | null; lowStockAt: number; stock: number | null; levels: Level[]; nodes: TreeNode[]; images: GalleryImage[]
  categoryIds: string[]
}

/** A new product copied from another: which photo galleries to reuse (see productSchema.copyPhotos). */
export type CopyPhotos = { fromProductId: string; galleries: Array<{ from: string; to: string }> }

export function ProductEditor({ storeSlug, initial, storeUrl, copyPhotos, categories = [] }: { storeSlug: string; initial: EditorInitial; storeUrl?: string | null; copyPhotos?: CopyPhotos; categories?: CategoryOpt[] }) {
  const router = useRouter()
  const toast = useToast()
  const [info, setInfo] = useState({
    sku: initial.sku, title: initial.title, description: htmlToText(initial.descriptionHtml), gstRate: String(initial.gstRate), hsn: initial.hsn, unit: initial.unit,
    minOrderQty: String(initial.minOrderQty), price: paiseToInput(initial.basePricePaise), mrp: paiseToInput(initial.mrpPaise), lowStockAt: String(initial.lowStockAt),
    stock: initial.stock == null ? '' : String(initial.stock),
    live: initial.status === 'active',
  })
  const [levels, setLevels] = useState<Level[]>(initial.levels)
  const [nodes, setNodesState] = useState<TreeNode[]>(initial.nodes)
  const [images, setImages] = useState<GalleryImage[]>(initial.images)
  const [allCats, setAllCats] = useState<CategoryOpt[]>(categories)
  const [categoryIds, setCategoryIdsState] = useState<string[]>(() => initial.categoryIds.filter((id) => categories.some((c) => c.id === id)))
  const [updatedAt, setUpdatedAt] = useState(initial.updatedAt)
  const [savedNodeIds, setSavedNodeIds] = useState(() => new Set(initial.nodes.map((n) => n.id)))
  const [dirty, setDirty] = useState(!!copyPhotos) // a filled-in copy is unsaved work
  // Photos picked for colours not saved yet: they upload right after Create / Save.
  const [pending, setPendingState] = useState<PendingPhoto[]>([])
  // Existing product: photos upload/delete at once, but Save stays clickable so it never looks stuck.
  const [photosSaved, setPhotosSaved] = useState(false)
  const [progress, setProgress] = useState('')
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const archived = initial.status === 'archived'

  const set = (k: keyof typeof info, v: string | boolean) => { setInfo((x) => ({ ...x, [k]: v })); setDirty(true); setErrors((e) => ({ ...e, [k]: '' })) }
  const setNodes = (fn: (n: TreeNode[]) => TreeNode[]) => { setNodesState(fn); setDirty(true) }
  const setLevelsDirty = (l: Level[]) => { setLevels(l); setDirty(true) }
  const setCategoryIds = (ids: string[]) => { setCategoryIdsState(ids); setDirty(true) }
  const setPending = (fn: (p: PendingPhoto[]) => PendingPhoto[]) => { setPendingState(fn); setDirty(true) }
  const setImagesSaved = (fn: (i: GalleryImage[]) => GalleryImage[]) => { setImages(fn); setPhotosSaved(true) }

  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  const basePaise = toPaise(info.price || '0') ?? 0
  const [min, max] = useMemo(() => priceRange(nodes, basePaise), [nodes, basePaise])
  const leaves = levels.length ? leafNodes(nodes).filter((n) => n.depth === levels.length) : []
  const stock = leaves.reduce((s, n) => s + (n.stock ?? 0), 0)
  // Copied photos follow their colour: a colour removed before saving drops its photos.
  const colourIds = new Set(nodes.filter((n) => n.depth === 1).map((n) => n.id))
  const keepGallery = (g: string) => (g === 'product' ? levels.length === 0 : colourIds.has(g))
  const copiedPhotos = !initial.id && copyPhotos ? images.filter((i) => keepGallery(i.galleryId)) : []
  const toUpload = pending.filter((p) => keepGallery(p.galleryId)) // a colour removed before saving drops its photos

  /** Uploads the waiting photos once their product/colours exist. Returns how many failed. */
  async function uploadPending(productId: string, list: PendingPhoto[]) {
    let failed = 0
    for (const [i, p] of list.entries()) {
      setProgress(`Uploading photos ${i + 1} of ${list.length}…`)
      try {
        await uploadPhoto(storeSlug, p.file, { kind: 'product_image', productId, galleryId: p.galleryId === 'product' ? productId : p.galleryId })
      } catch (e) {
        failed++
        toast.error(`Could not upload ${p.file.name}`, errorText(e))
      }
    }
    setProgress('')
    for (const p of pending) URL.revokeObjectURL(p.url)
    setPendingState([])
    return failed
  }

  async function save() {
    const basePricePaise = toPaise(info.price)
    if (basePricePaise === null) { setErrors({ basePricePaise: 'Enter the price, e.g. 450' }); setError('Please check the highlighted fields'); return }
    const filled = fillSkus(nodes, info.sku.toUpperCase(), levels.length)
    const payload = {
      updatedAt: updatedAt ?? undefined, sku: info.sku, title: info.title, descriptionHtml: textToHtml(info.description), gstRate: Number(info.gstRate), hsn: info.hsn,
      unit: info.unit || 'pcs', minOrderQty: Number(info.minOrderQty) || 1, basePricePaise, mrpPaise: info.mrp ? toPaise(info.mrp) : null,
      lowStockAt: Number(info.lowStockAt) || 0, status: info.live ? 'active' : 'draft', levels, nodes: filled, categoryIds,
      stock: levels.length || info.stock.trim() === '' ? null : Math.max(0, Math.trunc(Number(info.stock) || 0)),
      ...(!initial.id && copyPhotos ? { copyPhotos: { ...copyPhotos, galleries: copyPhotos.galleries.filter((g) => keepGallery(g.to)) } } : {}),
    }
    setBusy(true); setError(''); setErrors({})
    try {
      if (!initial.id) {
        // One click: create, upload the photos picked, then back to the product list.
        const r = await api<{ id: string }>(`/api/admin/${storeSlug}/products`, { body: payload })
        const sent = toUpload.length
        const failed = await uploadPending(r.id, toUpload)
        setDirty(false)
        if (failed) {
          toast.error('Product created, but some photos did not upload', 'Add them again on this page.')
          router.replace(`/admin/${storeSlug}/products/${r.id}`)
          return
        }
        const photos = copiedPhotos.length + sent
        toast.success('Product created', photos ? `${photos} photo${photos === 1 ? '' : 's'} added.` : 'You can add photos any time from the product list.')
        router.replace(`/admin/${storeSlug}/products`)
        return
      }
      const r = await api<{ updatedAt: string }>(`/api/admin/${storeSlug}/products/${initial.id}`, { method: 'PUT', body: payload })
      setNodesState(filled); setUpdatedAt(r.updatedAt); setSavedNodeIds(new Set(filled.map((n) => n.id))); setDirty(false)
      const failed = toUpload.length ? await uploadPending(initial.id, toUpload) : 0
      setPhotosSaved(false)
      if (failed) toast.error('Product saved, but some photos did not upload', 'Add them again below.')
      else toast.success('Product saved')
      router.refresh()
    } catch (e) {
      setError(errorText(e)); setErrors(fieldErrors(e))
      toast.error('Not saved', errorText(e))
    } finally { setBusy(false) }
  }

  /** After a delete: unsaved edits no longer matter, back to the list. */
  function leave() {
    setDirty(false)
    router.replace(`/admin/${storeSlug}/products`)
    router.refresh()
  }

  async function setArchived(next: boolean) {
    setBusy(true)
    try {
      const r = await api<{ changed: number; skipped: number }>(`/api/admin/${storeSlug}/products/bulk`, { body: { action: next ? 'archive' : 'restore', ids: [initial.id] } })
      if (r.skipped) toast.error('Could not restore', 'Your plan limit is reached. Archive another product first.')
      else toast.success(next ? 'Product archived' : 'Product restored')
      router.refresh()
    } catch (e) { toast.error('Could not update', errorText(e)) } finally { setBusy(false) }
  }

  return (
    <div className="pb-24">
      <div className="grid gap-6 xl:grid-cols-[1fr_340px]">
        <div className="space-y-6">
          <Card>
            <CardHeader title="Basics" />
            <CardBody className="grid gap-4 sm:grid-cols-3">
              <Input label="Title" value={info.title} onChange={(e) => set('title', e.target.value)} error={errors.title} required fieldClassName="sm:col-span-2" placeholder="Cotton Printed Kurti" disabled={archived} />
              <Input label="Product SKU" value={info.sku} onChange={(e) => set('sku', e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ''))} error={errors.sku} required className="font-mono uppercase" placeholder="KRT-101" disabled={archived} />
              <Textarea label="Description" rows={6} value={info.description} onChange={(e) => set('description', e.target.value)} error={errors.descriptionHtml} fieldClassName="sm:col-span-3" disabled={archived}
                hint="Leave a blank line between paragraphs. Start a line with “- ” for a bullet point." placeholder={'Soft cotton with a block print.\n\n- Length: 44 inches\n- Machine wash'} />
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Options, prices and stock" description="Levels go from top to bottom, e.g. Color → Size. Leave a price empty to use the price above it." />
            <CardBody>
              <VariantEditor levels={levels} setLevels={setLevelsDirty} nodes={nodes} setNodes={setNodes} basePricePaise={basePaise} productSku={info.sku}
                storeSlug={storeSlug} productId={initial.id} savedNodeIds={savedNodeIds} images={images} setImages={setImagesSaved} pending={pending} setPending={setPending} />
              {errors.nodes && <p className="mt-3 text-sm font-medium text-rose-600">{errors.nodes}</p>}
            </CardBody>
          </Card>
        </div>
        <div className="space-y-6 xl:sticky xl:top-20 xl:h-fit">
          <Card>
            <CardHeader title="Status" />
            <CardBody className="space-y-4">
              {archived ? (
                <div className="space-y-3 text-sm text-zinc-600">
                  <p>This product is archived, so it is hidden from your store and does not count in your plan.</p>
                  <Button full variant="outline" loading={busy} icon={<ArchiveRestore className="size-4" />} onClick={() => setArchived(false)}>Restore product</Button>
                  {initial.id && <DeleteProducts storeSlug={storeSlug} ids={[initial.id]} names={[info.title || info.sku]} onDone={leave} />}
                </div>
              ) : (
                <>
                  <Switch checked={info.live} onChange={(v) => set('live', v)} label={info.live ? 'Live in store' : 'Draft'} description={info.live ? 'Customers can see and order it.' : 'Hidden from customers until you turn it on.'} />
                  {initial.id && <div className="flex gap-2 border-t border-zinc-100 pt-4">
                    {storeUrl && <Button size="sm" variant="ghost" href={storeUrl} icon={<Eye className="size-4" />}>View in store</Button>}
                    <Button size="sm" variant="ghost" className="ml-auto text-zinc-500" icon={<Archive className="size-4" />} onClick={() => setArchived(true)}>Archive</Button>
                    <DeleteProducts storeSlug={storeSlug} ids={[initial.id]} names={[info.title || info.sku]} onArchive={() => setArchived(true)} onDone={leave} />
                  </div>}
                </>
              )}
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Categories" description="Pick one or more. Customers filter by them on your store." />
            <CardBody>
              <CategoryPicker storeSlug={storeSlug} all={allCats} setAll={setAllCats} value={categoryIds} onChange={setCategoryIds} disabled={archived} />
              {errors.categoryIds && <p className="mt-2 text-sm font-medium text-rose-600">{errors.categoryIds}</p>}
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Price and tax" />
            <CardBody className="grid grid-cols-2 gap-4">
              <Input label="Base price" prefix="₹" inputMode="decimal" value={info.price} onChange={(e) => set('price', e.target.value)} error={errors.basePricePaise} required hint="Before GST" />
              <Input label="MRP" prefix="₹" inputMode="decimal" value={info.mrp} onChange={(e) => set('mrp', e.target.value)} error={errors.mrpPaise} hint="Optional, shown struck out" />
              <Select label="GST rate" value={info.gstRate} onChange={(e) => set('gstRate', e.target.value)}>{GST_RATES.map((r) => <option key={r} value={r}>{r}%</option>)}</Select>
              <Input label="HSN code" inputMode="numeric" value={info.hsn} onChange={(e) => set('hsn', e.target.value.replace(/\D/g, '').slice(0, 8))} error={errors.hsn} placeholder="6204" />
              <Input label="Unit" value={info.unit} onChange={(e) => set('unit', e.target.value.slice(0, 12))} placeholder="pcs" />
              <Input label="Min. order" type="number" min={1} value={info.minOrderQty} onChange={(e) => set('minOrderQty', e.target.value)} error={errors.minOrderQty} hint="Per product" />
              {levels.length === 0 && <Input label="Stock" type="number" min={0} value={info.stock} onChange={(e) => set('stock', e.target.value)} hint="Empty = not tracked" />}
              <Input label="Low-stock alert at" type="number" min={0} value={info.lowStockAt} onChange={(e) => set('lowStockAt', e.target.value)} fieldClassName={levels.length === 0 ? '' : 'col-span-2'} />
            </CardBody>
          </Card>
          <Card className="p-5 text-sm">
            <p className="text-xs font-semibold uppercase tracking-wide text-zinc-400">Summary</p>
            <dl className="mt-3 space-y-2">
              <div className="flex justify-between"><dt className="text-zinc-500">Price</dt><dd className="font-medium tabular-nums">{min === max ? formatINR(min) : `${formatINR(min)} – ${formatINR(max)}`}</dd></div>
              <div className="flex justify-between"><dt className="text-zinc-500">Sellable items</dt><dd className="font-medium tabular-nums">{levels.length ? leaves.length : 1}</dd></div>
              {levels.length > 0 && <div className="flex justify-between"><dt className="text-zinc-500">Total stock</dt><dd className="font-medium tabular-nums">{stock}</dd></div>}
              <div className="flex justify-between"><dt className="text-zinc-500">Photos</dt><dd className="font-medium tabular-nums">{(initial.id ? images.length : copiedPhotos.length) + toUpload.length}</dd></div>
            </dl>
          </Card>
        </div>
      </div>
      {!archived && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-zinc-200 bg-white/90 backdrop-blur lg:left-64">
          <div className="mx-auto flex max-w-[1400px] items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-8">
            <p className={cn('truncate text-sm', error ? 'font-medium text-rose-600' : 'text-zinc-500')}>{error || progress || (dirty ? 'You have unsaved changes' : photosSaved ? 'Photos saved' : initial.id ? 'All changes saved' : 'New product')}</p>
            <div className="flex gap-2">
              <Button variant="outline" href={`/admin/${storeSlug}/products`}>Back</Button>
              <Button loading={busy} onClick={save} icon={<Save className="size-4" />} disabled={!dirty && !photosSaved && !!initial.id}>{initial.id ? 'Save' : 'Create product'}</Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
