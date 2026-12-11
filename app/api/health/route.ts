// Plain health check for going live: open /api/health to see WHICH part is broken.
// It never shows secret values, only setting NAMES and the database's own error message.
export const dynamic = 'force-dynamic'

type Check = { ok: boolean; detail?: string }

function hint(message: string) {
  if (/invalid url/i.test(message)) return 'DATABASE_URL is not a proper address. It must start with postgresql:// — paste the full Transaction pooler URI from Supabase → Connect, put the password without [ ] brackets, and use a password with only letters and numbers.'
  if (/tenant\/user .* not found/i.test(message)) return 'Wrong DATABASE_URL server. Copy the Transaction pooler URI again from Supabase → Connect.'
  if (/password authentication failed/i.test(message)) return 'Wrong database password inside DATABASE_URL.'
  if (/ENOTFOUND|getaddrinfo/i.test(message)) return 'The DATABASE_URL server name does not exist. Copy it again from Supabase → Connect.'
  if (/ECONNREFUSED|timeout|ETIMEDOUT/i.test(message)) return 'Could not reach the database. Use the Transaction pooler (port 6543), not the direct address.'
  if (/relation .* does not exist/i.test(message)) return 'Tables are missing. Run db/supabase/01_schema.sql in the Supabase SQL editor.'
  return ''
}

export async function GET() {
  const result: Record<string, Check> = {}

  // 1. Settings
  let envOk = false
  try {
    await import('@/lib/server/env')
    envOk = true
    result.settings = { ok: true }
  } catch (e) {
    const text = e instanceof Error ? e.message : String(e)
    // The message lists only setting names and rules, never values.
    result.settings = { ok: false, detail: text.replace(/^Invalid environment settings:\s*/, '').split('\n').map((s) => s.trim()).join('; ') }
  }
  const url = process.env.DATABASE_URL ?? ''
  if (process.env.VERCEL && (!url || url.startsWith('pglite:'))) {
    result.database = { ok: false, detail: 'DATABASE_URL is empty. Add the Supabase Transaction pooler URI in Vercel → Settings → Environment Variables, then redeploy.' }
  } else if (envOk) {
    // 2. Database (connect + tables + master admin)
    try {
      const { getDb } = await import('@/lib/server/db')
      const db = await getDb()
      const [r] = await db.query<{ masters: number }>(`select count(*)::int as masters from platform_users where role = 'master_admin'`)
      result.database = { ok: true }
      result.masterAdmin = r.masters > 0 ? { ok: true } : { ok: false, detail: 'No master admin yet. Fill in and run db/supabase/02_start_data.sql.' }
    } catch (e) {
      const text = e instanceof Error ? e.message : String(e)
      result.database = { ok: false, detail: [hint(text), text.replace(/postgres(ql)?:\/\/\S+/g, '[hidden]')].filter(Boolean).join(' — ') }
    }
  }

  // 3. Hosts (just names, so a wrong domain is easy to spot)
  result.hosts = { ok: !!process.env.APP_HOST && !!process.env.PLATFORM_DOMAIN, detail: `APP_HOST=${process.env.APP_HOST ?? '(empty)'}, PLATFORM_DOMAIN=${process.env.PLATFORM_DOMAIN ?? '(empty)'}` }

  const ok = Object.values(result).every((c) => c.ok)
  return Response.json({ ok, ...result }, { status: ok ? 200 : 500, headers: { 'Cache-Control': 'no-store' } })
}
