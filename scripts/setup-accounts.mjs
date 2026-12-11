// Creates the first logins on a live database, without the master panel.
//
//   npm run setup:accounts            (reads .env.setup.local — git-ignored)
//
// 1. MASTER admin  → ready to log in: password + WhatsApp OTP to MASTER_MOBILE on every login.
// 2. Plans + platform settings (same as db/supabase/02_start_data.sql). Never duplicated.
// 3. Optional ADMIN (store owner) → an invite link is printed. The owner opens it, verifies the mobile
//    by WhatsApp OTP and sets their own password. ADMIN_EMAIL_VERIFIED=true skips the email OTP
//    (use it when that mailbox can't receive mail yet). Skipped if ADMIN_ADDRESS1/CITY/STATE_CODE/PINCODE are empty.
//    ADMIN_PASSWORD set → no invite: the owner gets a ready login (password + WhatsApp OTP), mobile and email marked verified.
//
// Running it again is safe: an existing master is only updated (name, mobile, password), an existing
// admin is left alone and a fresh invite link is printed if they haven't accepted yet.
import { createHash, randomBytes } from 'node:crypto'
import bcrypt from 'bcryptjs'
import postgres from 'postgres'

const e = (k, d = '') => (process.env[k] ?? d).trim()
const fail = (msg) => { console.error(`\n✖ ${msg}\n`); process.exit(1) }

function mobileOf(raw, label) {
  let d = raw.replace(/[^\d+]/g, '')
  if (d.startsWith('+91')) d = d.slice(3)
  else if (d.length === 12 && d.startsWith('91')) d = d.slice(2)
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1)
  if (!/^[6-9]\d{9}$/.test(d)) fail(`${label}: "${raw}" is not a 10-digit Indian mobile`)
  return `+91${d}`
}
function emailOf(raw, label) {
  const v = raw.toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) fail(`${label}: "${raw}" is not an email address (it needs an @)`)
  return v
}

const url = e('DATABASE_URL')
if (!url || !url.startsWith('postgres')) fail('DATABASE_URL is missing. Put it in .env.setup.local')
const appHost = e('APP_HOST', 'app.blousekart.com')

const master = {
  name: e('MASTER_NAME'), email: emailOf(e('MASTER_EMAIL'), 'MASTER_EMAIL'),
  mobile: mobileOf(e('MASTER_MOBILE'), 'MASTER_MOBILE'), password: process.env.MASTER_PASSWORD ?? '',
}
if (master.name.length < 2) fail('MASTER_NAME: at least 2 letters')
if (master.password.length < 8) fail('MASTER_PASSWORD: at least 8 characters')
if (master.password.length < 10) console.warn('! MASTER_PASSWORD is short. 12+ characters is much safer (the OTP still protects every login).')

const sql = postgres(url, { ssl: /localhost|127\.0\.0\.1/.test(url) || /sslmode=/.test(url) ? undefined : 'require', prepare: false, max: 1, onnotice: () => {} })
const sha256 = (s) => createHash('sha256').update(s).digest('hex')

try {
  const [{ ok }] = await sql`select to_regclass('public.platform_users') is not null as ok`
  if (!ok) fail('Tables are missing. Run db/supabase/01_schema.sql in Supabase first.')

  // ── 1. Master admin ──
  const hash = await bcrypt.hash(master.password, 12)
  const [existing] = await sql`select id, email from platform_users where role = 'master_admin' limit 1`
  if (existing) {
    await sql`update platform_users set name = ${master.name}, email = ${master.email}, mobile = ${master.mobile}, password_hash = ${hash},
                status = 'active', failed_logins = 0, locked_until = null, email_verified_at = coalesce(email_verified_at, now()),
                mobile_verified_at = coalesce(mobile_verified_at, now()) where id = ${existing.id}`
    console.log(`✔ Master admin updated: ${master.email} / ${master.mobile}`)
  } else {
    await sql`insert into platform_users (role, name, email, mobile, password_hash, status, email_verified_at, mobile_verified_at)
              values ('master_admin', ${master.name}, ${master.email}, ${master.mobile}, ${hash}, 'active', now(), now())`
    console.log(`✔ Master admin created: ${master.email} / ${master.mobile}`)
  }

  // ── 2. Plans + settings (only if missing) ──
  await sql`insert into platform_plans (code, name, billing_period, period_months, price_paise, price_includes_gst, max_products, is_public, features, sort_order) values
    ('monthly',   'Monthly',   'monthly',   1,  99900, false,  30, true, ${['30 products live', 'Bills on WhatsApp', 'Customer dues and accounts']}, 0),
    ('quarterly', 'Quarterly', 'quarterly', 3, 249900, false,  50, true, ${['50 products live', 'Bills on WhatsApp', 'Save 17% vs monthly']}, 1),
    ('yearly',    'Yearly',    'yearly',   12, 899900, false, 100, true, ${['100 products live', 'Bills on WhatsApp', 'Best value: save 25%']}, 2)
    on conflict do nothing`
  await sql`insert into platform_settings (key, value) values ('grace_days', '7'::jsonb), ('reminder_days', '[7, 3, 1]'::jsonb) on conflict (key) do nothing`
  const [{ n }] = await sql`select count(*)::int as n from platform_plans`
  console.log(`✔ Plans ready (${n})`)

  // ── 3. Admin (store owner) ──
  const a = {
    name: e('ADMIN_NAME'), company: e('ADMIN_COMPANY'), address1: e('ADMIN_ADDRESS1'), address2: e('ADMIN_ADDRESS2'),
    city: e('ADMIN_CITY'), state: e('ADMIN_STATE_CODE'), pincode: e('ADMIN_PINCODE'), gstin: e('ADMIN_GSTIN').toUpperCase(),
  }
  if (!e('ADMIN_MOBILE')) {
    console.log('– No ADMIN_MOBILE: store owner skipped')
  } else if (!a.address1 || !a.city || !a.state || !a.pincode) {
    console.log('– Store owner skipped: fill ADMIN_ADDRESS1, ADMIN_CITY, ADMIN_STATE_CODE and ADMIN_PINCODE (printed on bills)')
  } else {
    const mobile = mobileOf(e('ADMIN_MOBILE'), 'ADMIN_MOBILE')
    const email = emailOf(e('ADMIN_EMAIL'), 'ADMIN_EMAIL')
    if (!/^\d{2}$/.test(a.state)) fail('ADMIN_STATE_CODE: the 2-digit GST state code, e.g. 24 for Gujarat, 27 for Maharashtra')
    if (!/^[1-9]\d{5}$/.test(a.pincode)) fail('ADMIN_PINCODE: 6 digits')
    if (a.gstin && !/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(a.gstin)) fail('ADMIN_GSTIN does not look right')
    const [masterRow] = await sql`select id from platform_users where role = 'master_admin' limit 1`
    let [u] = await sql`select id, status from platform_users where lower(email) = ${email} or mobile = ${mobile} limit 1`
    const adminPassword = process.env.ADMIN_PASSWORD ?? ''
    if (adminPassword && adminPassword.length < 8) fail('ADMIN_PASSWORD: at least 8 characters')
    if (u && u.status !== 'invited' && !adminPassword) {
      console.log(`✔ Store owner ${email} already has an active login — nothing to do`)
    } else {
      await sql.begin(async (q) => {
        if (!u) {
          ;[u] = await q`insert into platform_users (role, name, email, mobile, status, created_by) values ('admin', ${a.name || a.company}, ${email}, ${mobile}, 'invited', ${masterRow.id}) returning id, status`
          await q`insert into admin_profiles (user_id, company_name, gstin, address1, address2, city, state_code, pincode, business_mobile, business_email)
                  values (${u.id}, ${a.company}, ${a.gstin || null}, ${a.address1}, ${a.address2 || null}, ${a.city}, ${a.state}, ${a.pincode}, ${mobile}, ${email})`
          console.log(`✔ Store owner created: ${a.company} (${email} / ${mobile})`)
        }
        if (adminPassword) {
          await q`update platform_users set password_hash = ${await bcrypt.hash(adminPassword, 12)}, status = 'active', failed_logins = 0, locked_until = null,
                    email_verified_at = coalesce(email_verified_at, now()), mobile_verified_at = coalesce(mobile_verified_at, now()) where id = ${u.id}`
          await q`update invites set used_at = now() where user_id = ${u.id} and used_at is null`
          console.log(`✔ Store owner login ready: ${email} (or ${mobile}) + password, then WhatsApp OTP`)
          return
        }
        if (e('ADMIN_EMAIL_VERIFIED') === 'true') await q`update platform_users set email_verified_at = coalesce(email_verified_at, now()) where id = ${u.id}`
        const token = randomBytes(32).toString('base64url')
        await q`update invites set used_at = now() where user_id = ${u.id} and used_at is null`
        await q`insert into invites (user_id, token_hash, expires_at) values (${u.id}, ${sha256(token)}, now() + interval '72 hours')`
        console.log(`\n  Invite link (send it to the store owner; works once, 72 hours):\n  https://${appHost}/invite/${token}\n`)
      })
    }
  }
  console.log(`\nNext: log in at https://${appHost}/login → Master → Stores → New store (pick the owner, slug, plan).`)
} finally {
  await sql.end({ timeout: 2 })
}
