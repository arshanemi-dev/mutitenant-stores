// Sets a new password for a master admin or a seller (store admin), without the panel.
//
//   npm run password:set -- --email someone@example.com             (live DB, from .env.setup.local)
//   npm run password:set:local -- --email admin@demo.local         (this computer's dev database)
//
// The new password is asked for with hidden typing (twice). For automation you can give it as the
// NEW_PASSWORD environment variable instead. Never put it on the command line: it stays in shell history.
//
// It also clears failed logins and the lockout, signs the person out everywhere (all sessions revoked)
// and writes an audit_log entry. The WhatsApp OTP on login is unchanged.
//
// Same rules as the panel: 10–72 characters, letters and numbers, not a common password.
import { createInterface } from 'node:readline'
import bcrypt from 'bcryptjs'

const fail = (msg) => { console.error(`\n✖ ${msg}\n`); process.exit(1) }
const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`)
  return i > 0 ? process.argv[i + 1] : undefined
}
if (process.argv.includes('--password')) fail('Do not pass the password as an argument. Run without it and type it when asked, or set NEW_PASSWORD.')

const email = (arg('email') ?? '').trim().toLowerCase()
if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) fail('Give the account email: --email someone@example.com')
const local = process.argv.includes('--local')

function checkRules(p) {
  if (p.length < 10) return 'Use at least 10 characters'
  if (p.length > 72) return 'Use at most 72 characters'
  if (!/[a-zA-Z]/.test(p) || !/\d/.test(p)) return 'Use letters and numbers'
  if (['password123', '1234567890', 'qwerty1234'].includes(p.toLowerCase())) return 'This password is too common'
  return null
}

/** Reads a line without showing what is typed. */
function askHidden(question) {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true })
    rl._writeToOutput = (s) => { if (s.includes(question)) rl.output.write(s); else if (s.includes('\n') || s.includes('\r')) rl.output.write('\n') }
    rl.question(question, (answer) => { rl.close(); resolve(answer) })
  })
}

async function newPassword() {
  if (process.env.NEW_PASSWORD) return process.env.NEW_PASSWORD
  if (!process.stdin.isTTY) fail('No terminal to type in. Set NEW_PASSWORD instead.')
  const a = await askHidden('New password: ')
  const b = await askHidden('Type it again: ')
  if (a !== b) fail('The two passwords are different. Nothing was changed.')
  return a
}

async function openDb() {
  if (local) {
    const { PGlite } = await import('@electric-sql/pglite')
    const dir = (process.env.DATABASE_URL ?? '').startsWith('pglite:') ? process.env.DATABASE_URL.slice(7) : '.data/pglite'
    const pg = new PGlite(dir)
    return { query: async (text, params) => (await pg.query(text, params)).rows, end: () => pg.close() }
  }
  const url = (process.env.DATABASE_URL ?? '').trim()
  if (!url.startsWith('postgres')) fail('DATABASE_URL is missing. Put it in .env.setup.local (or use --local for the dev database).')
  const { default: postgres } = await import('postgres')
  const sql = postgres(url, { ssl: /localhost|127\.0\.0\.1/.test(url) || /sslmode=/.test(url) ? undefined : 'require', prepare: false, max: 1, onnotice: () => {} })
  return { query: (text, params) => sql.unsafe(text, params), end: () => sql.end() }
}

const password = await newPassword()
const problem = checkRules(password)
if (problem) fail(`Password not accepted: ${problem}. Nothing was changed.`)

const db = await openDb()
try {
  const [user] = await db.query(`select id, role, name, status from platform_users where lower(email) = $1`, [email])
  if (!user) fail(`No master admin or seller has the email ${email}.`)
  if (user.status === 'closed') fail('This account is closed. Reopen it in the master panel first.')

  const hash = await bcrypt.hash(password, 12)
  await db.query('begin')
  await db.query(
    `update platform_users set password_hash = $2, failed_logins = 0, locked_until = null where id = $1`, [user.id, hash])
  const revoked = await db.query(
    `update sessions set revoked_at = now(), revoke_reason = 'password_reset'
     where subject_type = 'platform_user' and subject_id = $1 and revoked_at is null returning id_hash`, [user.id])
  await db.query(
    `insert into audit_log (actor_type, actor_id, action, target_type, target_id, after) values ('system', null, 'user.password_reset', $1, $2, $3::jsonb)`,
    [user.role === 'master_admin' ? 'master_admin' : 'admin', user.id, JSON.stringify({ via: 'scripts/set-password.mjs', sessionsRevoked: revoked.length })])
  await db.query('commit')

  const who = user.role === 'master_admin' ? 'Master admin' : 'Seller'
  console.log(`✔ ${who} ${user.name} <${email}>: password changed.`)
  console.log(`  Lockout cleared. Signed out of ${revoked.length} session${revoked.length === 1 ? '' : 's'}.`)
  if (user.status === 'invited') console.log('  ! This account has not accepted its invite yet: the invite link still has to be used to activate it.')
  if (user.status === 'paused') console.log('  ! This account is paused: it cannot log in until it is resumed in the master panel.')
} catch (e) {
  await db.query('rollback').catch(() => {})
  fail(e.message)
} finally {
  await db.end()
}
