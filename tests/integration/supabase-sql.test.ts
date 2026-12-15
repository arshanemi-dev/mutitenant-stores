import { describe, expect, it, vi } from 'vitest'
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import bcrypt from 'bcryptjs'
import { PGlite } from '@electric-sql/pglite'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'
import { migrate } from '@/lib/server/db/migrate'
import { seedDemoIfEmpty } from '@/lib/server/db/seed'
import type { Db, Queryable } from '@/lib/server/db/driver'

// db/supabase/*.sql — the files to run in the Supabase SQL Editor — checked on a real Postgres (PGlite).

const dir = path.resolve('db')
const schemaSql = readFileSync(path.join(dir, 'supabase', '01_schema.sql'), 'utf8')
const startSql = readFileSync(path.join(dir, 'supabase', '02_start_data.sql'), 'utf8')
const fill = (sql: string) => sql
  .replace("'Your Name'", "'Platform Owner'").replace("'you@yourcompany.com'", "'Owner@Example.com'")
  .replace("'+919876543210';", "'+919811122233';").replace("'Change-Me-12345';", "'Strong-Pass-2026';")

async function freshDb() {
  const pg = await PGlite.create({ extensions: { pgcrypto } })
  // Supabase's Data API roles, so the lock is really tested.
  await pg.exec('create role anon; create role authenticated;')
  const wrap = (x: typeof pg | any): Queryable => ({ query: async (t, p) => (await x.query(t, p as any[])).rows, exec: async (t) => { await x.exec(t) } })
  const db: Db = { kind: 'pglite', ...wrap(pg), tx: (fn) => pg.transaction((t) => fn(wrap(t))), close: () => pg.close() }
  return db
}

describe('Supabase SQL files', () => {
  it('01_schema.sql is up to date with every migration file', () => {
    for (const group of ['platform', 'store']) {
      for (const f of readdirSync(path.join(dir, group)).filter((x) => x.endsWith('.sql'))) {
        const sum = createHash('sha256').update(readFileSync(path.join(dir, group, f), 'utf8')).digest('hex')
        expect(schemaSql, `run "npm run db:sql" — ${group}/${f} is missing or changed`).toContain(`('${group}/${f}', '${sum}')`)
      }
    }
  })

  it('builds the whole schema, can run twice, and the app then has nothing left to do', async () => {
    const db = await freshDb()
    await db.exec(schemaSql)
    await db.exec(schemaSql) // second run: every step skipped
    const [{ n }] = await db.query<{ n: number }>('select count(*)::int as n from _platform_migrations')
    expect(n).toBe(11) // platform 0001–0006 + store 0001–0005
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined)
    await migrate(db)
    expect(warn).not.toHaveBeenCalled()  // same checksums as the app's runner
    expect(info).not.toHaveBeenCalled()  // nothing applied again
    warn.mockRestore(); info.mockRestore()
    const tables = await db.query<{ relname: string; relrowsecurity: boolean }>(
      `select c.relname, c.relrowsecurity from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname = 'public' and c.relkind = 'r'`)
    expect(tables.length).toBeGreaterThan(30)
    expect(tables.filter((t) => !t.relrowsecurity).map((t) => t.relname)).toEqual([]) // row level security on every table
    const [p] = await db.query<{ anon: boolean; auth: boolean }>(
      `select has_table_privilege('anon', 'public.orders', 'select') as anon, has_table_privilege('authenticated', 'public.platform_users', 'select') as auth`)
    expect(p).toEqual({ anon: false, auth: false }) // the public API key can't read anything
    await db.close()
  })

  it('02_start_data.sql refuses the example values, then makes the master admin, plans and settings once', async () => {
    const db = await freshDb()
    await db.exec(schemaSql)
    await expect(db.exec(startSql)).rejects.toThrow(/Fill in your name/)
    await db.exec('rollback') // the SQL Editor ends a failed run by itself; here we do it
    await db.exec(fill(startSql))
    await db.exec(fill(startSql)) // again: nothing doubled
    const masters = await db.query<{ email: string; mobile: string; password_hash: string; status: string }>(`select email, mobile, password_hash, status from platform_users where role = 'master_admin'`)
    expect(masters).toHaveLength(1)
    expect(masters[0]).toMatchObject({ email: 'owner@example.com', mobile: '+919811122233', status: 'active' })
    expect(await bcrypt.compare('Strong-Pass-2026', masters[0].password_hash)).toBe(true) // the app's login check accepts it
    const plans = await db.query<{ code: string; max_products: number }>('select code, max_products from platform_plans order by sort_order')
    expect(plans).toEqual([{ code: 'monthly', max_products: 30 }, { code: 'quarterly', max_products: 50 }, { code: 'yearly', max_products: 100 }])
    const [{ n }] = await db.query<{ n: number }>('select count(*)::int as n from platform_settings')
    expect(n).toBe(2)
    await db.close()
  })

  it('demo data on top of the start data reuses your master admin and plans, and runs only once', async () => {
    const db = await freshDb()
    await db.exec(schemaSql)
    await db.exec(fill(startSql))
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined)
    await seedDemoIfEmpty(db)
    await seedDemoIfEmpty(db) // demo store already there: nothing added
    info.mockRestore()
    const users = await db.query<{ role: string; email: string; created_by: string | null }>('select role, email, created_by from platform_users order by role desc')
    const [owner] = await db.query<{ id: string }>(`select id from platform_users where role = 'master_admin'`)
    expect(users.map((u) => [u.role, u.email])).toEqual([['master_admin', 'owner@example.com'], ['admin', 'admin@demo.local']])
    expect(users[1].created_by).toBe(owner.id)
    const [{ plans }] = await db.query<{ plans: number }>('select count(*)::int as plans from platform_plans')
    expect(plans).toBe(3)
    const stores = await db.query<{ id: string; slug: string }>('select id, slug from stores')
    expect(stores.map((s) => s.slug)).toEqual(['demo'])
    const [{ products }] = await db.query<{ products: number }>('select count(*)::int as products from products')
    expect(products).toBe(6)
    const [{ orders }] = await db.query<{ orders: number }>('select count(*)::int as orders from orders')
    expect(orders).toBe(4)
    const [{ queued }] = await db.query<{ queued: number }>(`select count(*)::int as queued from notification_outbox where status = 'queued'`)
    expect(queued).toBe(0)
    await db.close()
  })
})
