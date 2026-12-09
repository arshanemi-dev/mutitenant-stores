import { body, clientIp, route } from '@/lib/server/api'
import { getDb } from '@/lib/server/db'
import { loginSchema, startPanelLogin } from '@/lib/server/auth/panelLogin'

export const POST = route(async (req) => {
  const input = await body(req, loginSchema)
  return startPanelLogin(await getDb(), input, { ip: clientIp(req), userAgent: req.headers.get('user-agent') ?? undefined })
})
