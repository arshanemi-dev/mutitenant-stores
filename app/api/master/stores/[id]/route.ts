import { z } from 'zod'
import { ApiError, body, route } from '@/lib/server/api'
import { getDb } from '@/lib/server/db'
import { requireMaster } from '@/lib/server/auth/guards'
import { closePlanRequest, connectOwnSupabase, disconnectOwnSupabase, updateStoreSettings } from '@/lib/server/repos/platform'
import { changePlanNow, recordPlatformPayment, renewSubscription } from '@/lib/server/repos/subscriptions'
import { audit } from '@/lib/server/security/limits'

const mode = z.enum(['cash', 'upi', 'bank', 'cheque', 'razorpay', 'other'])
const schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('settings'), storageMode: z.enum(['supabase', 'r2']).optional(), storageQuotaGb: z.number().min(0.1).max(1000).optional(), extraProductSlots: z.number().int().min(0).max(10000).optional(), productLimit: z.number().int().min(1).max(100000).nullable().optional(), suspended: z.boolean().optional() }),
  z.object({ action: z.literal('renew'), planId: z.uuid(), discountPaise: z.number().int().min(0).optional(), paid: z.object({ mode, reference: z.string().max(60).optional() }).optional() }),
  z.object({ action: z.literal('change_plan'), planId: z.uuid(), discountPaise: z.number().int().min(0).optional() }),
  z.object({ action: z.literal('payment'), subscriptionId: z.uuid(), amountPaise: z.number().int().min(1), mode, reference: z.string().max(60).optional(), receivedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }),
  z.object({ action: z.literal('void_payment'), paymentId: z.uuid(), reason: z.string().trim().min(3).max(200) }),
  z.object({ action: z.literal('close_request'), requestId: z.uuid(), status: z.enum(['done', 'rejected']) }),
  z.object({ action: z.literal('own_supabase_connect'), url: z.string().trim().min(10).max(200), secretKey: z.string().trim().max(400).optional(), dbUrl: z.string().trim().max(500).optional() }),
  z.object({ action: z.literal('own_supabase_disconnect') }),
])

export const PATCH = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const user = await requireMaster()
  const { id } = await params
  const input = await body(req, schema)
  const db = await getDb()
  const [store] = await db.query('select id from stores where id = $1', [id])
  if (!store) throw new ApiError(404, 'Store not found')
  switch (input.action) {
    case 'settings': return { ok: true, ...(await updateStoreSettings(db, id, input, user.id)) }
    case 'renew': return { sub: await renewSubscription(db, { storeId: id, planId: input.planId, actorId: user.id, discountPaise: input.discountPaise, paid: input.paid }) }
    case 'change_plan': return changePlanNow(db, { storeId: id, planId: input.planId, actorId: user.id, discountPaise: input.discountPaise })
    case 'payment': {
      const [sub] = await db.query('select id from store_subscriptions where id = $1 and store_id = $2', [input.subscriptionId, id])
      if (!sub) throw new ApiError(404, 'Subscription not found')
      await db.tx(async (q) => {
        await recordPlatformPayment(q, { storeId: id, subscriptionId: input.subscriptionId, amountPaise: input.amountPaise, mode: input.mode, reference: input.reference, receivedOn: input.receivedOn, createdBy: user.id })
        await audit(q, { actorType: 'master', actorId: user.id, storeId: id, action: 'platform_payment.record', after: input })
      })
      return { ok: true }
    }
    case 'void_payment': {
      await db.tx(async (q) => {
        const [p] = await q.query<{ subscription_id: string }>(`update platform_payments set status = 'void', void_reason = $3 where id = $1 and store_id = $2 and status = 'recorded' returning subscription_id`, [input.paymentId, id, input.reason])
        if (!p) throw new ApiError(404, 'Payment not found')
        const [{ paid }] = await q.query<{ paid: number }>(`select coalesce(sum(amount_paise), 0)::bigint as paid from platform_payments where subscription_id = $1 and status = 'recorded'`, [p.subscription_id])
        await q.query(`update store_subscriptions set payment_status = case when $2 >= price_paise - discount_paise then 'paid' when $2 > 0 then 'partly_paid' else 'unpaid' end where id = $1`, [p.subscription_id, paid])
        await audit(q, { actorType: 'master', actorId: user.id, storeId: id, action: 'platform_payment.void', after: input })
      })
      return { ok: true }
    }
    case 'close_request': await closePlanRequest(db, input.requestId, input.status, user.id); return { ok: true }
    case 'own_supabase_connect': return { ok: true, ...(await connectOwnSupabase(db, id, input, user.id)) }
    case 'own_supabase_disconnect': await disconnectOwnSupabase(db, id, user.id); return { ok: true }
  }
})
