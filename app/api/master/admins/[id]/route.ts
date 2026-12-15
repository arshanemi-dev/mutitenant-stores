import { z } from 'zod'
import { body, route } from '@/lib/server/api'
import { getDb } from '@/lib/server/db'
import { requireMaster } from '@/lib/server/auth/guards'
import { resendInvite, setAdminStatus, setMaxStores, updateCompany } from '@/lib/server/repos/users'
import { companySchema } from '@/lib/shared/schemas'

const schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('company'), data: companySchema.extend({ name: z.string().trim().min(2).max(80) }) }),
  z.object({ action: z.literal('status'), status: z.enum(['active', 'paused']) }),
  z.object({ action: z.literal('resend') }),
  z.object({ action: z.literal('max_stores'), maxStores: z.number().int().min(1).max(1000).nullable() }),
])

export const PATCH = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const user = await requireMaster()
  const { id } = await params
  const input = await body(req, schema)
  const db = await getDb()
  if (input.action === 'company') await updateCompany(db, id, input.data, user.id)
  else if (input.action === 'status') await setAdminStatus(db, id, input.status, user.id)
  else if (input.action === 'max_stores') await setMaxStores(db, id, input.maxStores, user.id)
  else return { ok: true, ...(await resendInvite(db, id, user.id)) }
  return { ok: true }
})
