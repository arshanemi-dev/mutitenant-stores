import 'server-only'
import { z } from 'zod'

// All settings are checked once at boot. In production a missing or short secret stops the app;
// in development safe local defaults are used so `npm run dev` works with no .env file.

const isProd = process.env.NODE_ENV === 'production'
const devDefault = (v: string) => (isProd ? undefined : v)
// Demo data goes into the local PGlite database by default. A real Postgres / Supabase gets it only
// when SEED_DEMO=true is set on purpose, and never in production (lib/server/db/index.ts).
const realDb = !!process.env.DATABASE_URL && !process.env.DATABASE_URL.startsWith('pglite:')

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  APP_HOST: z.string().default('app.localhost:3030'),
  PLATFORM_DOMAIN: z.string().default('localhost:3030'),
  DATABASE_URL: z.string().optional(),
  SEED_DEMO: z.enum(['true', 'false']).default(isProd || realDb ? 'false' : 'true'),
  SESSION_SECRET: z.string().min(32).default(devDefault('dev-session-secret-change-me-0123456789abcdef')!),
  OTP_HMAC_SECRET: z.string().min(32).default(devDefault('dev-otp-secret-change-me-0123456789abcdefghij')!),
  /** base64 of 32 random bytes. Rotation: add DATA_ENCRYPTION_KEY_v2 later (plans/04 §9). */
  DATA_ENCRYPTION_KEY: z.string().min(40).default(devDefault('ZGV2LWRhdGEta2V5LWNoYW5nZS1tZS0wMTIzNDU2Nzg5YWI=')!),
  CRON_SECRET: z.string().min(16).optional(),
  STORAGE_DIR: z.string().default('.data/uploads'),
  /** Cloudflare R2 — used for stores the master admin sets to "Cloudflare R2". */
  R2_ACCOUNT_ID: z.string().optional(),
  R2_ACCESS_KEY_ID: z.string().optional(),
  R2_SECRET_ACCESS_KEY: z.string().optional(),
  R2_BUCKET: z.string().optional(),
  R2_ENDPOINT: z.url().optional().or(z.literal('').transform(() => undefined)),
  /** Optional public address of the bucket (custom domain or r2.dev). Empty = photos go through /media/r2/…. */
  R2_PUBLIC_URL: z.url().optional().or(z.literal('').transform(() => undefined)),
  MSG91_AUTH_KEY: z.string().optional(),
  MSG91_WHATSAPP_NUMBER: z.string().optional(),
  MSG91_WA_OTP_TEMPLATE: z.string().optional(),
  MSG91_WA_LANGUAGE: z.string().default('en'),
  /** The WhatsApp template's namespace, from MSG91 (optional; the admin panel sends it too). */
  MSG91_WA_NAMESPACE: z.string().optional(),
  /** 'false' when the OTP template has no copy-code / URL button. */
  MSG91_WA_OTP_BUTTON: z.enum(['true', 'false']).default('true'),
  MSG91_SMS_TEMPLATE_ID: z.string().optional(),
  MSG91_SMS_OTP_VAR: z.string().default('VAR1'),
  /** SMTP mailbox for email codes and invites. Port 465 = SSL, 587 = STARTTLS. */
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().default(465),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  EMAIL_FROM: z.string().optional(),
  NEXT_PUBLIC_PLATFORM_NAME: z.string().default('StoreDesk'),
  /** Keep every store's photos in R2 (needed on Vercel: no lasting disk). Automatic on Vercel. */
  FILES_ON_R2: z.enum(['true', 'false']).default(process.env.VERCEL ? 'true' : 'false'),
  TURNSTILE_SECRET_KEY: z.string().optional(),
  NEXT_PUBLIC_TURNSTILE_SITE_KEY: z.string().optional(),
  /** Sellers' own domains: with these, a custom domain is added to the Vercel project by itself. */
  VERCEL_API_TOKEN: z.string().optional(),
  VERCEL_PROJECT_ID: z.string().optional(),
  VERCEL_TEAM_ID: z.string().optional(),
})

function load() {
  const parsed = schema.safeParse(process.env)
  if (!parsed.success) {
    const fields = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('\n  ')
    throw new Error(`Invalid environment settings:\n  ${fields}`)
  }
  return parsed.data
}

export const env = load()
/** The panels run on this machine (app.localhost:3030): a `next start` build here works like dev. */
export const isLocal = /(^|\.)localhost(:\d+)?$|^127\.0\.0\.1(:\d+)?$/.test(env.APP_HOST.toLowerCase())
// "Local mode": plain http, the dev inbox for codes, demo data in PGlite. True for `next dev`, and for
// `next start` on localhost. A real deployment (APP_HOST = a real domain) is never local.
export const isDev = env.NODE_ENV !== 'production' || isLocal

/** "demo" → "demo.localhost:3030" */
export const storeHost = (slug: string) => `${slug}.${env.PLATFORM_DOMAIN}`
export const appUrl = (path = '/') => `${isDev ? 'http' : 'https'}://${env.APP_HOST}${path}`
export const storeUrl = (host: string, path = '/') => `${isDev ? 'http' : 'https'}://${host}${path}`
