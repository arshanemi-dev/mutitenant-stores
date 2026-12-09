import { z } from 'zod'
import { body, route } from '@/lib/server/api'
import { getDb } from '@/lib/server/db'
import { requireMaster } from '@/lib/server/auth/guards'
import { updatePlan } from '@/lib/server/repos/platform'
import { planSchema } from '@/lib/shared/schemas'

export const PATCH = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const user = await requireMaster()
  const { id } = await params
  await updatePlan(await getDb(), id, await body(req, planSchema.extend({ archived: z.boolean().optional() })), user.id)
  return { ok: true }
})
