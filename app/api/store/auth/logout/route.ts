import { route } from '@/lib/server/api'
import { getDb } from '@/lib/server/db'
import { endSession } from '@/lib/server/auth/sessions'

export const POST = route(async () => {
  await endSession(await getDb(), 'customer')
  return { ok: true }
})
