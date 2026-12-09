import { ApiError, route } from '@/lib/server/api'
import { getDb } from '@/lib/server/db'
import { apiStorefront, requireCustomer } from '@/lib/server/storefront'
import { buildBillPdf, loadBill, pdfResponse } from '@/lib/server/bills/pdf'

/** A customer downloads their own bill (order history). */
export const GET = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const { store } = await apiStorefront()
  const customer = await requireCustomer(store.id)
  const { id } = await params
  const db = await getDb()
  const bill = await loadBill(db, store.id, id)
  if (!bill || bill.order.customer_id !== customer.id) throw new ApiError(404, 'Bill not found')
  return pdfResponse(await buildBillPdf(bill), `${bill.invoice.invoice_no}.pdf`, req.nextUrl.searchParams.has('download'))
})
