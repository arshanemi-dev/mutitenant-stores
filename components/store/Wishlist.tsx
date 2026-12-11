'use client'

import { createContext, useCallback, useContext, useMemo, useState } from 'react'
import { Heart } from 'lucide-react'
import { api, errorText } from '@/lib/client/api'
import { cn } from '@/lib/shared/cn'
import { useToast } from '@/components/ui/Toast'

// The logged-in buyer's wishlist (saved in the database, per buyer). Logged-out visitors get no
// hearts at all: the wishlist exists only after login.

type Ctx = { enabled: boolean; ids: Set<string>; has: (id: string) => boolean; toggle: (id: string, title?: string) => Promise<void> }
const WishCtx = createContext<Ctx>({ enabled: false, ids: new Set(), has: () => false, toggle: async () => {} })

export function WishlistProvider({ enabled, initial, children }: { enabled: boolean; initial: string[]; children: React.ReactNode }) {
  const toast = useToast()
  const [ids, setIds] = useState(() => new Set(initial))
  const toggle = useCallback(async (id: string, title?: string) => {
    const on = !ids.has(id)
    const flip = (value: boolean) => setIds((s) => { const n = new Set(s); if (value) n.add(id); else n.delete(id); return n })
    flip(on) // show it at once; undo if the server says no
    try {
      await api('/api/store/wishlist', { body: { productId: id, on } })
      toast.success(on ? 'Saved to wishlist' : 'Removed from wishlist', title)
    } catch (e) {
      flip(!on)
      toast.error('Could not update your wishlist', errorText(e))
    }
  }, [ids, toast])
  const value = useMemo<Ctx>(() => ({ enabled, ids, has: (id) => ids.has(id), toggle }), [enabled, ids, toggle])
  return <WishCtx.Provider value={value}>{children}</WishCtx.Provider>
}

export const useWishlist = () => useContext(WishCtx)

/** Heart button. Renders nothing when the buyer is not logged in. */
export function WishButton({ productId, title, className, size = 'md' }: { productId: string; title?: string; className?: string; size?: 'sm' | 'md' }) {
  const w = useWishlist()
  const [pop, setPop] = useState(0)
  if (!w.enabled) return null
  const on = w.has(productId)
  return (
    <button
      type="button"
      onClick={(e) => { e.preventDefault(); e.stopPropagation(); setPop((n) => n + 1); void w.toggle(productId, title) }}
      aria-pressed={on}
      aria-label={on ? 'Remove from wishlist' : 'Save to wishlist'}
      title={on ? 'Remove from wishlist' : 'Save to wishlist'}
      className={cn('grid shrink-0 place-items-center rounded-full bg-white/90 shadow-sm ring-1 ring-black/5 backdrop-blur transition hover:scale-105 focus-visible:outline-2 focus-visible:outline-st-primary',
        size === 'sm' ? 'size-8' : 'size-10', className)}>
      <Heart key={pop} className={cn(size === 'sm' ? 'size-4' : 'size-5', pop > 0 && 'animate-heart-pop', on ? 'fill-rose-500 text-rose-500' : 'text-zinc-600')} />
    </button>
  )
}
