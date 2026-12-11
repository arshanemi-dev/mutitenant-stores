import { NextResponse, type NextRequest } from 'next/server'
import { env, isDev } from '@/lib/server/env'
import { getDb } from '@/lib/server/db'
import { safeEqualHex, sha256 } from '@/lib/server/security/crypto'
import { runSubscriptionClock } from '@/lib/server/repos/subscriptions'
import { deliverDue } from '@/lib/server/notify'
import { sweepReservations } from '@/lib/server/storage'
import { recheckDomains } from '@/lib/server/domains'

// Hourly job (Vercel Cron sends "Authorization: Bearer $CRON_SECRET"): plan clock, message retries, upload cleanup.
async function run(req: NextRequest) {
  const given = req.headers.get('authorization')?.replace(/^Bearer /, '') ?? ''
  const ok = env.CRON_SECRET ? safeEqualHex(sha256(given), sha256(env.CRON_SECRET)) : isDev
  if (!ok) return NextResponse.json({ error: 'Not allowed' }, { status: 401 })
  const db = await getDb()
  const clock = await runSubscriptionClock(db)
  const sent = await deliverDue(db)
  const swept = await sweepReservations(db)
  const domainsChecked = await recheckDomains(db).catch((e) => { console.error('[cron] domains', e); return 0 })
  return NextResponse.json({ ok: true, ...clock, messagesSent: sent, uploadsCleaned: swept, domainsChecked })
}

export const GET = run
export const POST = run
