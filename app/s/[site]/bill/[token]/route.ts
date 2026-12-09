import { getDb } from '@/lib/server/db'
import { getStorefront } from '@/lib/server/repos/stores'
import { checkShareSig, parseShareToken } from '@/lib/server/bills/share'
import { buildBillPdf, loadBill, pdfResponse } from '@/lib/server/bills/pdf'
import { rateLimit } from '@/lib/server/security/limits'
import { clientIp, errorResponse } from '@/lib/server/api'

// Public bill link (sent on WhatsApp): /bill/{invoiceId}.{signature}. Anyone with the link can view.
export async function GET(req: Request, { params }: { params: Promise<{ site: string; token: string }> }) {
  try {
    const { site, token } = await params
    const sf = await getStorefront(decodeURIComponent(site))
    const t = parseShareToken(token)
    const notFound = () => new Response('This bill link is not valid.', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
    if (!sf || !t) return notFound()
    const db = await getDb()
    await rateLimit(db, `bill-link:${clientIp(req)}`, 120, 3600)
    const [inv] = await db.query<{ order_id: string; share_salt: string; share_revoked_at: Date | null }>(
      'select order_id, share_salt, share_revoked_at from invoices where store_id = $1 and id = $2', [sf.store.id, t.invoiceId])
    if (!inv || inv.share_revoked_at || !checkShareSig(t.invoiceId, inv.share_salt, t.sig)) return notFound()
    const bill = await loadBill(db, sf.store.id, inv.order_id)
    if (!bill) return notFound()
    const res = pdfResponse(await buildBillPdf(bill), `${bill.invoice.invoice_no}.pdf`, new URL(req.url).searchParams.has('download'))
    res.headers.set('X-Robots-Tag', 'noindex')
    return res
  } catch (e) {
    return errorResponse(e)
  }
}
