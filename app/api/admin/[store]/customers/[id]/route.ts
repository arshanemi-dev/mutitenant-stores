import { z } from 'zod'
import { body, route } from '@/lib/server/api'
import { adminCtx, type StoreCtx } from '@/lib/server/adminRoute'
import { updateCustomer } from '@/lib/server/repos/customers'
import { customerSchema } from '@/lib/shared/schemas'

const schema = customerSchema.and(z.object({ status: z.enum(['active', 'blocked']).optional() }))

export const PATCH = route<StoreCtx<{ id: string }>>(async (req, ctx) => {
  const { db, user, store, params } = await adminCtx(ctx)
  await updateCustomer(db, store.id, params.id, await body(req, schema), user.id)
  return { ok: true }
})

/** Open bills + balance, for the "record payment" form. */
export const GET = route<StoreCtx<{ id: string }>>(async (_req, ctx) => {
  const { db, store, params } = await adminCtx(ctx)
  const { customerLedger } = await import('@/lib/server/repos/accounts')
  const l = await customerLedger(db, store.id, params.id)
  return { balancePaise: l.balancePaise, open: l.open.map((b) => ({ orderId: b.orderId, orderNo: b.orderNo, placedAt: b.placedAt, totalPaise: b.totalPaise, openPaise: b.openPaise })) }
})
