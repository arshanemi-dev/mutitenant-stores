// The R2 bucket's browser rules (CORS): ANY site may upload (PUT), read (GET/HEAD) and delete (DELETE).
//
//   npm run r2:cors              (shows the bucket's rules now)
//   npm run r2:cors -- --apply   (writes the rule below)
//
// Why "any site" is safe here: CORS only decides which web pages may *talk* to the bucket. Every upload
// or delete still needs a short-lived link signed by the app (presignUpload), and photos are public
// anyway. So every store address — blousekart.com, {slug}.blousekart.com, sellers' own domains,
// local dev — works without keeping a list. Reads .env.vercel.local.
import { S3Client, GetBucketCorsCommand, PutBucketCorsCommand } from '@aws-sdk/client-s3'

const e = (k) => (process.env[k] ?? '').trim()
const fail = (m) => { console.error(`\n✖ ${m}\n`); process.exit(1) }
const APPLY = process.argv.includes('--apply')
for (const k of ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET']) if (!e(k)) fail(`${k} is missing in .env.vercel.local`)

const RULE = { AllowedOrigins: ['*'], AllowedMethods: ['PUT', 'GET', 'HEAD', 'DELETE'], AllowedHeaders: ['content-type'], MaxAgeSeconds: 3600 }

const s3 = new S3Client({
  region: 'auto', endpoint: e('R2_ENDPOINT') || `https://${e('R2_ACCOUNT_ID')}.r2.cloudflarestorage.com`, forcePathStyle: true,
  credentials: { accessKeyId: e('R2_ACCESS_KEY_ID'), secretAccessKey: e('R2_SECRET_ACCESS_KEY') },
})
const show = (rules) => rules.length ? rules.map((r) => `  origins: ${(r.AllowedOrigins ?? []).join(', ')}\n  methods: ${(r.AllowedMethods ?? []).join(', ')}`).join('\n\n') : '  (no rules: browsers cannot upload)'
const read = () => s3.send(new GetBucketCorsCommand({ Bucket: e('R2_BUCKET') })).then((r) => r.CORSRules ?? [], (x) => (x.name === 'NoSuchCORSConfiguration' ? [] : fail(`Could not read the bucket rules: ${x.message}`)))

const now = await read()
console.log(`\nBucket "${e('R2_BUCKET')}" — now:\n${show(now)}\n`)
const same = now.length === 1 && now[0].AllowedOrigins?.length === 1 && now[0].AllowedOrigins[0] === '*' && RULE.AllowedMethods.every((m) => now[0].AllowedMethods?.includes(m))
if (same) { console.log('All set: every site can store and delete.\n'); process.exit(0) }
if (!APPLY) { console.log(`Wanted:\n${show([RULE])}\n\nNothing changed. Run again with --apply to write it.\n`); process.exit(0) }
await s3.send(new PutBucketCorsCommand({ Bucket: e('R2_BUCKET'), CORSConfiguration: { CORSRules: [RULE] } }))
console.log(`✔ Saved:\n${show(await read())}\n\nIt can take up to 30 seconds; then reload the page and upload again.\n`)
