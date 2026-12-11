import { body, route } from '@/lib/server/api'
import { adminCtx, quoteCtx, type StoreCtx } from '@/lib/server/adminRoute'
import { sellerSaveQuote } from '@/lib/server/repos/quotes'
import { sellerQuoteSchema } from '@/lib/shared/schemas'

/** The seller saves an open order: quantities, rates, % per line, order discount, note. */
export const PUT = route<StoreCtx<{ id: string }>>(async (req, ctx) => {
  const { db, user, store, params } = await adminCtx(ctx)
  return sellerSaveQuote(db, await quoteCtx(db, store), params.id, user.id, await body(req, sellerQuoteSchema))
})
