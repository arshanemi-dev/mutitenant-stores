import 'server-only'
import { env } from '../env'

// Email through your own SMTP mailbox (Hostinger, Zoho, Gmail app password…). Used for login codes sent
// to an email, the admin invite's email check, and as a copy of other messages when WhatsApp is not set up.

type Result = { ok: true; providerId?: string } | { ok: false; error: string }

export const emailConfigured = () => Boolean(env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS && env.EMAIL_FROM)

const g = globalThis as unknown as { __mtsMail?: Promise<any> }
function transport() {
  g.__mtsMail ??= import('nodemailer').then((m) => m.default.createTransport({
    host: env.SMTP_HOST, port: env.SMTP_PORT, secure: env.SMTP_PORT === 465,
    auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
  }))
  return g.__mtsMail
}

function compose(template: string, p: Record<string, any>): { subject: string; text: string } {
  const brand = p.store ?? env.NEXT_PUBLIC_PLATFORM_NAME
  switch (template) {
    case 'otp': return { subject: `${p.code} is your login code`, text: `Your one-time code is ${p.code}.\n\nIt works for 10 minutes. Never share it with anyone.` }
    case 'invite': return { subject: `You're invited to run ${p.company ?? 'your store'} on ${env.NEXT_PUBLIC_PLATFORM_NAME}`, text: `Open this link to set up your account (valid 72 hours):\n${p.link}` }
    case 'plan_reminder': return { subject: `${brand}: your ${p.plan} plan ends on ${p.endsOn}`, text: `Your ${p.plan} plan for ${brand} ends on ${p.endsOn}. Please renew to keep your store live.` }
    default: return { subject: `${brand}: order ${p.orderNo ?? ''}`.trim(), text: [`Order ${p.orderNo ?? ''} · ${p.total ?? ''}`, p.buyer ? `Buyer: ${p.buyer}` : '', p.link ?? ''].filter(Boolean).join('\n') }
  }
}

export async function sendEmail(to: string, template: string, payload: Record<string, any>): Promise<Result> {
  if (!emailConfigured()) return { ok: false, error: 'Email (SMTP) is not set up' }
  try {
    const { subject, text } = compose(template, payload)
    const info = await (await transport()).sendMail({ from: env.EMAIL_FROM, to, subject, text })
    return { ok: true, providerId: info.messageId }
  } catch (e: any) {
    return { ok: false, error: `Email failed: ${e?.message ?? e}` }
  }
}
