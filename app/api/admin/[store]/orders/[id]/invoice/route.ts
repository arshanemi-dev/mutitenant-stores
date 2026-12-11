import { body, route } from '@/lib/server/api'
import { adminCtx, quoteCtx, type StoreCtx } from '@/lib/server/adminRoute'
import { saveInvoice } from '@/lib/server/repos/quotes'
import { billShareUrl } from '@/lib/server/repos/orders'
import { invoiceNoSchema } from '@/lib/shared/schemas'

/** Save (or correct) the invoice number. The first save makes the bill. */
export const POST = route<StoreCtx<{ id: string }>>(async (req, ctx) => {
  const { db, user, store, params } = await adminCtx(ctx)
  const { invoiceNo } = await body(req, invoiceNoSchema)
  const r = await saveInvoice(db, await quoteCtx(db, store), params.id, user.id, invoiceNo)
  return { ...r, billUrl: await billShareUrl(db, store, params.id) }
})
