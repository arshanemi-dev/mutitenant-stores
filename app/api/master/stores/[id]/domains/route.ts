import { z } from 'zod'
import { ApiError, body, route } from '@/lib/server/api'
import { getDb } from '@/lib/server/db'
import { requireMaster } from '@/lib/server/auth/guards'
import { addDomain, checkDomain, listDomains, removeDomain, setPrimaryDomain } from '@/lib/server/domains'

type Ctx = { params: Promise<{ id: string }> }

async function storeOr404(id: string) {
  const db = await getDb()
  const [s] = await db.query<{ id: string }>('select id from stores where id = $1', [id])
  if (!s) throw new ApiError(404, 'Store not found')
  return db
}

export const GET = route<Ctx>(async (_req, { params }) => {
  await requireMaster()
  const { id } = await params
  return { domains: await listDomains(await storeOr404(id), id) }
})

/** Add the seller's own domain. */
export const POST = route<Ctx>(async (req, { params }) => {
  const user = await requireMaster()
  const { id } = await params
  const { host } = await body(req, z.object({ host: z.string().trim().min(3).max(260) }))
  const db = await storeOr404(id)
  return { domain: await addDomain(db, id, host, user.id) }
})

const action = z.object({ domainId: z.uuid(), action: z.enum(['check', 'primary', 'remove']) })

export const PATCH = route<Ctx>(async (req, { params }) => {
  const user = await requireMaster()
  const { id } = await params
  const input = await body(req, action)
  const db = await storeOr404(id)
  const [d] = await db.query<{ id: string }>(`select id from store_domains where id = $1 and store_id = $2 and status <> 'removed'`, [input.domainId, id])
  if (!d) throw new ApiError(404, 'Domain not found')
  if (input.action === 'check') return { domain: await checkDomain(db, d.id) }
  if (input.action === 'primary') await setPrimaryDomain(db, id, d.id, user.id)
  else await removeDomain(db, id, d.id, user.id)
  return { ok: true }
})
