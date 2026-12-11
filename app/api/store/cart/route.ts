import { z } from 'zod'
import { body, route } from '@/lib/server/api'
import { getDb } from '@/lib/server/db'
import { apiStorefront } from '@/lib/server/storefront'
import { billFor, priceCart } from '@/lib/server/repos/orders'
import { planUsage } from '@/lib/server/repos/subscriptions'
import { isStateCode } from '@/lib/shared/gstin'

const schema = z.object({
  items: z.array(z.object({ productId: z.uuid(), nodeId: z.uuid().nullable(), qty: z.number().int().min(1).max(100000) })).max(100),
  stateCode: z.string().optional(),
})

/** Prices the browser cart from the database, with GST for the delivery state. */
export const POST = route(async (req) => {
  const { store, settings, company } = await apiStorefront()
  const input = await body(req, schema)
  const db = await getDb()
  const usage = await planUsage(db, store.id)
  // A cart is only a request for a quotation: short stock is a warning, not a stop (the seller decides).
  const lines = await priceCart(db, store.id, input.items, { limit: usage.limit, allowBackorder: settings.checkout.allowBackorder, stock: 'warn' })
  const pos = input.stateCode && isStateCode(input.stateCode) ? input.stateCode : company.stateCode
  const ok = lines.filter((l) => !l.problem)
  const bill = billFor(ok, settings, company, pos)
  return {
    lines: lines.map((l) => ({ ...l, linePaise: l.unitPricePaise * l.qty })),
    totals: { subtotalPaise: bill.subtotalPaise, cgstPaise: bill.cgstPaise, sgstPaise: bill.sgstPaise, igstPaise: bill.igstPaise, roundOffPaise: bill.roundOffPaise, totalPaise: bill.totalPaise, intraState: bill.intraState },
    priceMode: settings.bill.priceMode, gstCharged: !!company.gstin, sellerState: company.stateCode,
  }
})
