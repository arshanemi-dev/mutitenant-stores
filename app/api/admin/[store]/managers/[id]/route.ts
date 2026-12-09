import { z } from 'zod'
import { body, clientIp, route } from '@/lib/server/api'
import { adminCtx, type StoreCtx } from '@/lib/server/adminRoute'
import { removeManager, sendManagerCode, setManagerActive, verifyManager } from '@/lib/server/repos/settings'

const schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('resend') }),
  z.object({ action: z.literal('verify'), challengeId: z.uuid(), code: z.string() }),
  z.object({ action: z.literal('active'), active: z.boolean() }),
])

export const PATCH = route<StoreCtx<{ id: string }>>(async (req, ctx) => {
  const { db, user, store, params } = await adminCtx(ctx)
  const input = await body(req, schema)
  if (input.action === 'resend') return sendManagerCode(db, store, params.id, clientIp(req))
  if (input.action === 'verify') { await verifyManager(db, store, params.id, input.challengeId, input.code, user.id); return { ok: true } }
  await setManagerActive(db, store.id, params.id, input.active, user.id)
  return { ok: true }
})

export const DELETE = route<StoreCtx<{ id: string }>>(async (_req, ctx) => {
  const { db, user, store, params } = await adminCtx(ctx)
  await removeManager(db, store.id, params.id, user.id)
  return { ok: true }
})
