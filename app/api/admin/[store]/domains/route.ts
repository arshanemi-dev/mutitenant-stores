import { z } from 'zod'
import { ApiError, body, route } from '@/lib/server/api'
import { adminCtx, type StoreCtx } from '@/lib/server/adminRoute'
import { addDomain, checkDomain, listDomains, removeDomain, setPrimaryDomain } from '@/lib/server/domains'
import { rateLimit } from '@/lib/server/security/limits'

// The store owner connects their OWN domain (Settings → Domains). Same steps as the master's
// Domains card, but the platform's own domain (blousekart.com) can only be given by the master.

export const GET = route<StoreCtx>(async (_req, ctx) => {
  const { db, store } = await adminCtx(ctx)
  return { domains: await listDomains(db, store.id) }
})

export const POST = route<StoreCtx>(async (req, ctx) => {
  const { db, user, store } = await adminCtx(ctx)
  await rateLimit(db, `domain:${store.id}`, 20, 3600, 'Too many tries. Please wait a little.')
  const { host } = await body(req, z.object({ host: z.string().trim().min(3).max(260) }))
  return { domain: await addDomain(db, store.id, host, { id: user.id, type: 'admin' }) }
})

const action = z.object({ domainId: z.uuid(), action: z.enum(['check', 'primary', 'remove']) })

export const PATCH = route<StoreCtx>(async (req, ctx) => {
  const { db, user, store } = await adminCtx(ctx)
  const input = await body(req, action)
  const [d] = await db.query<{ id: string }>(`select id from store_domains where id = $1 and store_id = $2 and status <> 'removed'`, [input.domainId, store.id])
  if (!d) throw new ApiError(404, 'Domain not found')
  const by = { id: user.id, type: 'admin' as const }
  if (input.action === 'check') {
    await rateLimit(db, `domain:${store.id}`, 20, 3600, 'Too many tries. Please wait a little.')
    return { domain: await checkDomain(db, d.id) }
  }
  if (input.action === 'primary') await setPrimaryDomain(db, store.id, d.id, by)
  else await removeDomain(db, store.id, d.id, by)
  return { ok: true }
})
