import { body, route } from '@/lib/server/api'
import { getDb } from '@/lib/server/db'
import { requireMaster } from '@/lib/server/auth/guards'
import { createPlan } from '@/lib/server/repos/platform'
import { planSchema } from '@/lib/shared/schemas'

export const POST = route(async (req) => {
  const user = await requireMaster()
  return { id: await createPlan(await getDb(), await body(req, planSchema), user.id) }
})
