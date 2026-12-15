'use client'

import { useState } from 'react'
import { Trash2 } from 'lucide-react'
import { api, errorText } from '@/lib/client/api'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { useToast } from '@/components/ui/Toast'

/** "Delete" button + confirm dialog. Deleting is for good; Archive is the undo-able way to hide. */
export function DeleteProducts({ storeSlug, ids, names, onDone, onArchive, size = 'sm', className }: {
  storeSlug: string; ids: string[]; names: string[]; onDone: () => void
  onArchive?: () => void; size?: 'sm' | 'md'; className?: string
}) {
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const one = ids.length === 1
  const what = one ? `“${names[0] ?? 'this product'}”` : `${ids.length} products`

  async function remove() {
    setBusy(true)
    try {
      const r = await api<{ changed: number }>(`/api/admin/${storeSlug}/products/bulk`, { body: { action: 'delete', ids } })
      toast.success(r.changed === 1 ? 'Product deleted' : `${r.changed} products deleted`)
      setOpen(false); onDone()
    } catch (e) { toast.error('Could not delete', errorText(e)) } finally { setBusy(false) }
  }

  return (
    <>
      <Button size={size} variant="ghost" className={className ?? 'text-rose-600 hover:bg-rose-50'} icon={<Trash2 className="size-4" />} onClick={() => setOpen(true)}>Delete</Button>
      <Modal open={open} onClose={() => !busy && setOpen(false)} size="sm" title={`Delete ${what}?`}
        description="This can’t be undone. Its options, prices, stock and photos are removed, and customers can no longer find it. Past orders and bills keep their details."
        footer={<>
          {onArchive && <Button variant="outline" className="mr-auto" disabled={busy} onClick={() => { setOpen(false); onArchive() }}>Archive instead</Button>}
          <Button variant="outline" disabled={busy} onClick={() => setOpen(false)}>Cancel</Button>
          <Button variant="danger" loading={busy} icon={<Trash2 className="size-4" />} onClick={remove}>{one ? 'Delete product' : `Delete ${ids.length}`}</Button>
        </>}>
        {!one && names.length > 0 && (
          <ul className="max-h-40 list-disc overflow-y-auto pl-5 text-sm text-zinc-600">
            {names.slice(0, 20).map((n, i) => <li key={i} className="truncate">{n}</li>)}
            {names.length > 20 && <li className="list-none text-zinc-400">and {names.length - 20} more</li>}
          </ul>
        )}
        {one && <p className="text-sm text-zinc-600">If you may sell it again, use <b>Archive</b>: it hides the product and you can restore it any time.</p>}
      </Modal>
    </>
  )
}
