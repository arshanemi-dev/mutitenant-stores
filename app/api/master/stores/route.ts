import { body, route } from '@/lib/server/api'
import { getDb } from '@/lib/server/db'
import { requireMaster } from '@/lib/server/auth/guards'
import { createStore } from '@/lib/server/repos/platform'
import { storeCreateSchema } from '@/lib/shared/schemas'

export const POST = route(async (req) => {
  const user = await requireMaster()
  const input = await body(req, storeCreateSchema)
  return createStore(await getDb(), input, user.id)
})
