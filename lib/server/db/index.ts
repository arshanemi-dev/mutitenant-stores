import 'server-only'
import { env, isDev } from '../env'
import { openPglite, openPostgres, type Db } from './driver'
import { migrate } from './migrate'

export type { Db, Queryable, Row } from './driver'
export { isUniqueViolation, pgArray, pgCode } from './driver'

// One database per server process. With PGlite (dev) the instance must be shared by every
// route, so it lives on globalThis (Next dev reloads modules but keeps the process).
const g = globalThis as unknown as { __mtsDb?: Promise<Db> }

export function getDb(): Promise<Db> {
  if (!g.__mtsDb) {
    g.__mtsDb = init().catch((e) => {
      g.__mtsDb = undefined
      throw e
    })
  }
  return g.__mtsDb
}

async function init(): Promise<Db> {
  const url = env.DATABASE_URL
  const db = !url || url.startsWith('pglite:')
    ? await openPglite(url ? url.slice('pglite:'.length) : '.data/pglite')
    : await openPostgres(url)
  await migrate(db)
  // Adds the demo store when it is missing (lib/server/db/seed.ts). Never on a production server.
  if (env.SEED_DEMO === 'true' && isDev) {
    const { seedDemoIfEmpty } = await import('./seed')
    await seedDemoIfEmpty(db)
  }
  return db
}

/** Store data access. Today every store uses the shared DB; own-Supabase stores come in Phase 5. */
export async function getStoreDb(_storeId: string): Promise<Db> {
  return getDb()
}
