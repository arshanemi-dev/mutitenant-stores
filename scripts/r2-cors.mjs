// Lets every store address upload photos straight to the R2 bucket (the bucket's CORS rules).
//
//   npm run r2:cors              (shows what would change)
//   npm run r2:cors -- --apply   (writes it)
//
// Allowed: https://APP_HOST, https://PLATFORM_DOMAIN, https://*.PLATFORM_DOMAIN, local dev, and every
// working own domain of a store (from the database). The app does the same by itself whenever a
// domain starts working or is removed (lib/server/domains.ts → syncUploadOrigins); this script is for
// now / after changing settings. Reads .env.vercel.local.
import { S3Client, GetBucketCorsCommand, PutBucketCorsCommand } from '@aws-sdk/client-s3'
import postgres from 'postgres'

const e = (k) => (process.env[k] ?? '').trim()
const fail = (m) => { console.error(`\n✖ ${m}\n`); process.exit(1) }
const APPLY = process.argv.includes('--apply')

for (const k of ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET', 'APP_HOST', 'PLATFORM_DOMAIN']) if (!e(k)) fail(`${k} is missing in .env.vercel.local`)
const platform = e('PLATFORM_DOMAIN').toLowerCase().replace(/:\d+$/, '')
const app = e('APP_HOST').toLowerCase()

const base = [`https://${app}`, `https://${platform}`, `https://*.${platform}`, 'http://app.localhost:3030', 'http://localhost:3030', 'http://*.localhost:3030']
let own = []
if (e('DATABASE_URL').startsWith('postgres')) {
  const sql = postgres(e('DATABASE_URL'), { prepare: false, max: 1, max_pipeline: 1, connect_timeout: 15 })
  try {
    own = (await sql`select distinct lower(host) as host from store_domains where kind = 'custom' and status = 'active'`).map((r) => r.host)
  } finally { await sql.end({ timeout: 5 }) }
} else console.log('  ! DATABASE_URL missing: stores’ own domains are not added')
const covered = (h) => h === platform || h.endsWith(`.${platform}`)
const want = [...new Set([...base, ...own.filter((h) => !covered(h)).map((h) => `https://${h}`)])]

const s3 = new S3Client({
  region: 'auto', endpoint: e('R2_ENDPOINT') || `https://${e('R2_ACCOUNT_ID')}.r2.cloudflarestorage.com`, forcePathStyle: true,
  credentials: { accessKeyId: e('R2_ACCESS_KEY_ID'), secretAccessKey: e('R2_SECRET_ACCESS_KEY') },
})
const now = await s3.send(new GetBucketCorsCommand({ Bucket: e('R2_BUCKET') })).then((r) => r.CORSRules ?? [], (x) => (x.name === 'NoSuchCORSConfiguration' ? [] : fail(`Could not read the bucket rules: ${x.message}`)))
const have = new Set(now.flatMap((r) => r.AllowedOrigins ?? []))

console.log(`\nBucket "${e('R2_BUCKET')}" — pages allowed to upload:\n`)
for (const o of want) console.log(`  ${have.has(o) ? '✔' : '+'} ${o}${have.has(o) ? '' : '   (missing — uploads from here fail now)'}`)
for (const o of have) if (!want.includes(o)) console.log(`  - ${o}   (not needed any more)`)

const same = want.length === have.size && want.every((o) => have.has(o)) && now.length === 1 && ['PUT', 'GET', 'HEAD'].every((m) => now[0].AllowedMethods?.includes(m))
if (same) { console.log('\nAll set: nothing to change.\n'); process.exit(0) }
if (!APPLY) { console.log('\nNothing changed. Run again with --apply to write it.\n'); process.exit(0) }
await s3.send(new PutBucketCorsCommand({
  Bucket: e('R2_BUCKET'),
  CORSConfiguration: { CORSRules: [{ AllowedOrigins: want, AllowedMethods: ['PUT', 'GET', 'HEAD'], AllowedHeaders: ['content-type'], MaxAgeSeconds: 3600 }] },
}))
console.log('\n✔ Saved. It can take up to 30 seconds; then reload the page and upload again.\n')
