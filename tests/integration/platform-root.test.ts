import { beforeAll, describe, expect, it, vi } from 'vitest'

// The platform's own bare domain (blousekart.com) can open ONE store, claimed in Master → Domains.
// Real (in-memory) Postgres; DNS is faked (every name points at Vercel), no network.
vi.hoisted(() => {
  process.env.PLATFORM_DOMAIN = 'blousekart.test'
  process.env.APP_HOST = 'app.blousekart.test'
})
vi.mock('node:dns/promises', () => ({ resolveCname: vi.fn(async () => []), resolve4: vi.fn(async () => ['76.76.21.21']) }))
vi.mock('next/navigation', () => ({ redirect: (url: string) => { throw new Error(`REDIRECT ${url}`) }, notFound: () => { throw new Error('NOT_FOUND') } }))

import { openPglite, type Db } from '@/lib/server/db/driver'
import { migrate } from '@/lib/server/db/migrate'
import { seedDemoIfEmpty } from '@/lib/server/db/seed'
import { addDomain, cleanDomain } from '@/lib/server/domains'
import { getStorefront, resolveStoreByHost, type StoreRow } from '@/lib/server/repos/stores'

let db: Db
let store: StoreRow
let master: string

beforeAll(async () => {
  db = await openPglite('memory')
  await migrate(db)
  await seedDemoIfEmpty(db)
  ;(globalThis as any).__mtsDb = Promise.resolve(db) // the app's shared database (lib/server/db)
  ;[store] = await db.query<StoreRow>(`select * from stores where slug = 'demo'`)
  ;[{ id: master }] = await db.query<{ id: string }>(`select id from platform_users where role = 'master_admin' limit 1`)
})

describe('the platform’s bare domain', () => {
  it('sends people to the panel login while no store has claimed it', async () => {
    expect(await resolveStoreByHost('blousekart.test')).toBeNull()
    // http in local/test mode, https on the live site
    await expect(getStorefront('blousekart.test')).rejects.toThrow(/^REDIRECT https?:\/\/app\.blousekart\.test\/$/)
    await expect(getStorefront('www.blousekart.test')).rejects.toThrow(/^REDIRECT https?:\/\/app\.blousekart\.test\/$/)
  })

  it('only the bare name and www. can be claimed; other names stay the platform’s', () => {
    expect(cleanDomain('https://blousekart.test/')).toEqual({ host: 'blousekart.test' })
    expect(cleanDomain('www.blousekart.test')).toEqual({ host: 'www.blousekart.test' })
    expect(cleanDomain('app.blousekart.test')).toHaveProperty('error')
    expect(cleanDomain('other.blousekart.test')).toHaveProperty('error')
  })

  it('once claimed, blousekart.com and www. both open that store; sub-domains keep working', async () => {
    const d = await addDomain(db, store.id, 'blousekart.test', master)
    expect(d.status).toBe('active')
    expect((await resolveStoreByHost('blousekart.test'))?.id).toBe(store.id)
    expect((await resolveStoreByHost('www.blousekart.test'))?.id).toBe(store.id)
    expect((await getStorefront('blousekart.test'))?.store.id).toBe(store.id)
    expect((await resolveStoreByHost('demo.blousekart.test'))?.id).toBe(store.id)
    expect(await resolveStoreByHost('nope.blousekart.test')).toBeNull()
  })

  it('one store only', async () => {
    const [{ id: other }] = await db.query<{ id: string }>(
      `insert into stores (admin_id, name, slug, status) values ($1, 'Other', 'other', 'active') returning id`, [store.admin_id])
    await expect(addDomain(db, other, 'blousekart.test', master)).rejects.toThrow(/already used/)
  })
})
