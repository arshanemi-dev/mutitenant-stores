import { body, clientIp, route } from '@/lib/server/api'
import { getDb } from '@/lib/server/db'
import { storeHostOfRequest } from '@/lib/server/auth/panelHost'
import { loginOtpSchema, verifyPanelLogin } from '@/lib/server/auth/panelLogin'

export const POST = route(async (req) => {
  const input = await body(req, loginOtpSchema)
  return verifyPanelLogin(await getDb(), input, { ip: clientIp(req), userAgent: req.headers.get('user-agent') ?? undefined, storeHost: await storeHostOfRequest() })
})
