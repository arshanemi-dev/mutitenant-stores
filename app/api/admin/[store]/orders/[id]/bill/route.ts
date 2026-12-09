import { ApiError, route } from '@/lib/server/api'
import { adminCtx, type StoreCtx } from '@/lib/server/adminRoute'
import { buildBillPdf, loadBill, pdfResponse } from '@/lib/server/bills/pdf'

export const GET = route<StoreCtx<{ id: string }>>(async (req, ctx) => {
  const { db, store, params } = await adminCtx(ctx)
  const bill = await loadBill(db, store.id, params.id)
  if (!bill) throw new ApiError(404, 'Bill not found')
  return pdfResponse(await buildBillPdf(bill), `${bill.invoice.invoice_no}.pdf`, req.nextUrl.searchParams.has('download'))
})
