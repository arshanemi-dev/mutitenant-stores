import { z } from 'zod'
import { ApiError, body, clientIp, route } from '@/lib/server/api'
import { getDb } from '@/lib/server/db'
import { issueOtp, verifyOtp } from '@/lib/server/auth/otp'
import { createSession } from '@/lib/server/auth/sessions'
import { completeInvite, getInvite, passwordSchema } from '@/lib/server/repos/users'

// Invite: verify mobile (WhatsApp OTP) and email (email OTP), then set a password.
const schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('send'), token: z.string().min(20).max(100), channel: z.enum(['mobile', 'email']) }),
  z.object({ action: z.literal('verify'), token: z.string().min(20).max(100), channel: z.enum(['mobile', 'email']), challengeId: z.uuid(), code: z.string() }),
  z.object({ action: z.literal('complete'), token: z.string().min(20).max(100), password: passwordSchema }),
])

export const POST = route(async (req) => {
  const input = await body(req, schema)
  const db = await getDb()
  const invite = await getInvite(db, input.token)
  if (!invite) throw new ApiError(404, 'This invite link has expired. Ask the platform to send a new one.')
  if (input.action === 'send') {
    const to = input.channel === 'mobile' ? invite.mobile : invite.email
    const r = await issueOtp(db, { purpose: input.channel === 'mobile' ? 'invite_mobile' : 'invite_email', channel: input.channel === 'mobile' ? 'whatsapp' : 'email', identifier: to, ip: clientIp(req), subjectId: invite.id })
    return { challengeId: r.challengeId }
  }
  if (input.action === 'verify') {
    const to = input.channel === 'mobile' ? invite.mobile : invite.email
    const ok = await verifyOtp(db, { challengeId: input.challengeId, code: input.code, purpose: input.channel === 'mobile' ? 'invite_mobile' : 'invite_email', identifier: to })
    if (ok.subjectId !== invite.id) throw new ApiError(400, 'This code is for another account')
    await db.query(`update platform_users set ${input.channel === 'mobile' ? 'mobile_verified_at' : 'email_verified_at'} = now() where id = $1`, [invite.id])
    return { ok: true }
  }
  const userId = await completeInvite(db, input.token, input.password)
  await createSession(db, 'admin', userId, { ip: clientIp(req), userAgent: req.headers.get('user-agent') ?? undefined })
  return { redirect: '/admin' }
})
