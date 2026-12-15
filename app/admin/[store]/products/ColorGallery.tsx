'use client'

import { useEffect, useRef, useState } from 'react'
import { DragDropProvider } from '@dnd-kit/react'
import { isSortable, useSortable } from '@dnd-kit/react/sortable'
import { ArrowLeftToLine, ArrowRightToLine, GripVertical, ImagePlus, MoreHorizontal, Trash2 } from 'lucide-react'
import { api, errorText } from '@/lib/client/api'
import { uploadPhoto } from '@/lib/client/upload'
import { cn } from '@/lib/shared/cn'
import { Spinner } from '@/components/ui/Spinner'
import { useToast } from '@/components/ui/Toast'

export type GalleryImage = { id: string; galleryId: string; position: number; variants: Record<string, string>; alt: string | null }
const MAX = 5
const MAX_BYTES = 30 * 1024 * 1024

/** Up to 5 photos for one colour: upload, drag to reorder, move first/last, delete. The first one is the cover. */
export function ColorGallery({ storeSlug, productId, galleryId, images, onChange, label }: {
  storeSlug: string; productId: string; galleryId: string; images: GalleryImage[]; onChange: (next: GalleryImage[]) => void; label: string
}) {
  const toast = useToast()
  const input = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState(0)
  const [menu, setMenu] = useState<string | null>(null)
  const list = [...images].sort((a, b) => a.position - b.position)
  const free = MAX - list.length - uploading

  async function saveOrder(next: GalleryImage[]) {
    const prev = list
    onChange(next.map((x, i) => ({ ...x, position: i })))
    try {
      await api(`/api/admin/${storeSlug}/images/reorder`, { body: { galleryId, ids: next.map((x) => x.id) } })
    } catch (e) { onChange(prev); toast.error('Could not save the order', errorText(e)) }
  }

  async function upload(files: FileList | null) {
    if (!files?.length) return
    const picked = [...files].slice(0, Math.max(0, free))
    if (files.length > picked.length) toast.info(`Only ${MAX} photos per colour`, `${files.length - picked.length} photo(s) were skipped.`)
    let current = list
    for (const file of picked) {
      if (file.size > MAX_BYTES) { toast.error(`${file.name} is too big`, 'Each photo can be at most 30 MB.'); continue }
      setUploading((n) => n + 1)
      try {
        const data = await uploadPhoto<{ image: GalleryImage }>(storeSlug, file, { kind: 'product_image', productId, galleryId })
        current = [...current, data.image]
        onChange(current)
      } catch (e) {
        toast.error(`Could not upload ${file.name}`, errorText(e))
      } finally { setUploading((n) => n - 1) }
    }
    if (input.current) input.current.value = ''
  }

  async function remove(id: string) {
    setMenu(null)
    const prev = list
    onChange(list.filter((x) => x.id !== id).map((x, i) => ({ ...x, position: i })))
    try { await api(`/api/admin/${storeSlug}/images/${id}`, { method: 'DELETE' }) } catch (e) { onChange(prev); toast.error('Could not delete the photo', errorText(e)) }
  }

  const moveTo = (id: string, where: 'first' | 'last') => {
    setMenu(null)
    const item = list.find((x) => x.id === id)!
    const rest = list.filter((x) => x.id !== id)
    saveOrder(where === 'first' ? [item, ...rest] : [...rest, item])
  }

  return (
    <div>
      <DragDropProvider onDragEnd={(event) => {
        if (event.canceled) return
        const { source } = event.operation
        if (isSortable(source) && source.initialIndex !== source.index) {
          const next = [...list]
          const [moved] = next.splice(source.initialIndex, 1)
          next.splice(source.index, 0, moved)
          saveOrder(next)
        }
      }}>
        <ul className="flex flex-wrap gap-3" aria-label={`Photos for ${label}`}>
          {list.map((img, index) => (
            <Thumb key={img.id} img={img} index={index} cover={index === 0} menuOpen={menu === img.id} onMenu={() => setMenu(menu === img.id ? null : img.id)}
              onFirst={() => moveTo(img.id, 'first')} onLast={() => moveTo(img.id, 'last')} onDelete={() => remove(img.id)} isLast={index === list.length - 1} />
          ))}
          {Array.from({ length: uploading }, (_, i) => (
            <li key={`u${i}`} className="grid size-24 place-items-center rounded-xl border border-dashed border-indigo-300 bg-indigo-50/50 text-indigo-600"><Spinner className="size-5" /></li>
          ))}
          {free > 0 && (
            <li>
              <button type="button" onClick={() => input.current?.click()}
                className="flex size-24 flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-zinc-200 text-zinc-500 transition hover:border-indigo-400 hover:bg-indigo-50/40 hover:text-indigo-600">
                <ImagePlus className="size-5" />
                <span className="text-[11px] font-medium">Add photo</span>
                <span className="text-[10px] text-zinc-400">{list.length}/{MAX}</span>
              </button>
              <input ref={input} type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,image/avif" multiple className="hidden" onChange={(e) => upload(e.target.files)} />
            </li>
          )}
        </ul>
      </DragDropProvider>
      <p className="mt-2 text-xs text-zinc-500">Drag to reorder. The first photo is the cover. JPG, PNG or WebP, up to 30 MB each — we resize them for fast loading.</p>
    </div>
  )
}

/** A photo picked before its colour (or product) is saved: uploaded right after Create / Save. */
export type PendingPhoto = { key: string; galleryId: string; file: File; url: string }

/**
 * Photos for a colour that is not saved yet (a new product, or a colour just added). They show at
 * once and upload when the product is created/saved — no second save needed. `copied` are photos
 * coming from "Copy from an existing product"; they come first, like on the server.
 */
export function PendingGallery({ galleryId, label, copied, photos, onAdd, onRemove }: {
  galleryId: string; label: string; copied: GalleryImage[]; photos: PendingPhoto[]
  onAdd: (photos: PendingPhoto[]) => void; onRemove: (key: string) => void
}) {
  const toast = useToast()
  const input = useRef<HTMLInputElement>(null)
  const free = MAX - copied.length - photos.length

  function add(files: FileList | null) {
    if (!files?.length) return
    const ok = [...files].filter((f) => {
      if (f.size <= MAX_BYTES) return true
      toast.error(`${f.name} is too big`, 'Each photo can be at most 30 MB.')
      return false
    })
    const picked = ok.slice(0, Math.max(0, free))
    if (ok.length > picked.length) toast.info(`Only ${MAX} photos per colour`, `${ok.length - picked.length} photo(s) were skipped.`)
    onAdd(picked.map((file) => ({ key: crypto.randomUUID(), galleryId, file, url: URL.createObjectURL(file) })))
    if (input.current) input.current.value = ''
  }

  return (
    <div>
      <ul className="flex flex-wrap gap-3" aria-label={`Photos for ${label}`}>
        {[...copied].sort((a, b) => a.position - b.position).map((img, i) => (
          <li key={img.id} className="relative size-24 rounded-xl bg-zinc-100 ring-1 ring-zinc-200">
            <img src={img.variants['400'] ?? Object.values(img.variants)[0]} alt={img.alt ?? ''} className="size-full rounded-xl object-cover" />
            {i === 0 && <span className="absolute left-1.5 top-1.5 rounded-md bg-zinc-900/80 px-1.5 py-0.5 text-[10px] font-semibold text-white">Cover</span>}
            <span className="absolute bottom-1.5 left-1.5 rounded-md bg-white/90 px-1.5 py-0.5 text-[10px] font-medium text-zinc-600">Copied</span>
          </li>
        ))}
        {photos.map((p, i) => (
          <li key={p.key} className="group relative size-24 rounded-xl bg-zinc-100 ring-1 ring-indigo-200">
            <img src={p.url} alt={p.file.name} className="size-full rounded-xl object-cover" />
            {copied.length === 0 && i === 0 && <span className="absolute left-1.5 top-1.5 rounded-md bg-zinc-900/80 px-1.5 py-0.5 text-[10px] font-semibold text-white">Cover</span>}
            <button type="button" onClick={() => onRemove(p.key)} aria-label={`Remove ${p.file.name}`}
              className="absolute right-1.5 top-1.5 grid size-6 place-items-center rounded-md bg-white/90 text-zinc-700 shadow-sm hover:text-rose-600"><Trash2 className="size-3.5" /></button>
          </li>
        ))}
        {free > 0 && (
          <li>
            <button type="button" onClick={() => input.current?.click()}
              className="flex size-24 flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-zinc-200 text-zinc-500 transition hover:border-indigo-400 hover:bg-indigo-50/40 hover:text-indigo-600">
              <ImagePlus className="size-5" />
              <span className="text-[11px] font-medium">Add photo</span>
              <span className="text-[10px] text-zinc-400">{copied.length + photos.length}/{MAX}</span>
            </button>
            <input ref={input} type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,image/avif" multiple className="hidden" onChange={(e) => add(e.target.files)} />
          </li>
        )}
      </ul>
      <p className="mt-2 text-xs text-zinc-500">{photos.length ? 'These upload when you save. ' : ''}The first photo is the cover. JPG, PNG or WebP, up to 30 MB each.</p>
    </div>
  )
}

function Thumb({ img, index, cover, menuOpen, onMenu, onFirst, onLast, onDelete, isLast }: {
  img: GalleryImage; index: number; cover: boolean; menuOpen: boolean; onMenu: () => void; onFirst: () => void; onLast: () => void; onDelete: () => void; isLast: boolean
}) {
  const { ref, handleRef, isDragging } = useSortable({ id: img.id, index })
  const [sure, setSure] = useState(false)
  useEffect(() => { if (!menuOpen) setSure(false) }, [menuOpen])
  return (
    <li ref={ref} className={cn('group relative size-24 rounded-xl bg-zinc-100 ring-1 ring-zinc-200', isDragging && 'z-10 opacity-80 shadow-xl ring-2 ring-indigo-500')}>
      <img src={img.variants['400']} alt={img.alt ?? ''} className="size-full rounded-xl object-cover" draggable={false} />
      {cover && <span className="absolute left-1.5 top-1.5 rounded-md bg-zinc-900/80 px-1.5 py-0.5 text-[10px] font-semibold text-white">Cover</span>}
      <button ref={handleRef} type="button" aria-label="Drag to reorder" className="absolute bottom-1.5 left-1.5 grid size-6 cursor-grab place-items-center rounded-md bg-white/90 text-zinc-600 opacity-0 shadow-sm transition group-hover:opacity-100 focus:opacity-100 active:cursor-grabbing">
        <GripVertical className="size-3.5" />
      </button>
      <button type="button" onClick={onMenu} aria-label="Photo options" aria-expanded={menuOpen} className="absolute right-1.5 top-1.5 grid size-6 place-items-center rounded-md bg-white/90 text-zinc-700 opacity-0 shadow-sm transition group-hover:opacity-100 focus:opacity-100 aria-expanded:opacity-100">
        <MoreHorizontal className="size-3.5" />
      </button>
      {menuOpen && (
        <div className="absolute right-0 top-9 z-20 w-40 animate-pop-in rounded-lg border border-zinc-200 bg-white p-1 text-[13px] shadow-xl">
          <button type="button" disabled={cover} onClick={onFirst} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-zinc-100 disabled:opacity-40"><ArrowLeftToLine className="size-3.5" /> Move to first</button>
          <button type="button" disabled={isLast} onClick={onLast} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-zinc-100 disabled:opacity-40"><ArrowRightToLine className="size-3.5" /> Move to last</button>
          <button type="button" onClick={() => (sure ? onDelete() : setSure(true))} className={cn('flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-rose-600 hover:bg-rose-50', sure && 'bg-rose-50 font-semibold')}><Trash2 className="size-3.5" /> {sure ? 'Tap again to delete' : 'Delete'}</button>
        </div>
      )}
    </li>
  )
}
