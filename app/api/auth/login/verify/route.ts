import { body, clientIp, route } from '@/lib/server/api'
import { getDb } from '@/lib/server/db'
import { loginOtpSchema, verifyPanelLogin } from '@/lib/server/auth/panelLogin'

export const POST = route(async (req) => {
  const input = await body(req, loginOtpSchema)
  return verifyPanelLogin(await getDb(), input, { ip: clientIp(req), userAgent: req.headers.get('user-agent') ?? undefined })
})
