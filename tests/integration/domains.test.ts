import { beforeAll, describe, expect, it, vi } from 'vitest'

// The seller's own domain, against a real (in-memory) Postgres. DNS is faked: no network.
vi.mock('node:dns/promises', () => ({
  resolveCname: vi.fn(async () => []),
  resolve4: vi.fn(async (host: string) => (host.startsWith('ready.') ? ['76.76.21.21'] : [])),
}))

import { openPglite, type Db } from '@/lib/server/db/driver'
import { migrate } from '@/lib/server/db/migrate'
import { seedDemoIfEmpty } from '@/lib/server/db/seed'
import { addDomain, checkDomain, listDomains, removeDomain, setPrimaryDomain } from '@/lib/server/domains'
import { storePrimaryHost } from '@/lib/server/repos/orders'
import type { StoreRow } from '@/lib/server/repos/stores'

let db: Db
let store: StoreRow
let master: string

beforeAll(async () => {
  db = await openPglite('memory')
  await migrate(db)
  await seedDemoIfEmpty(db)
  ;[store] = await db.query<StoreRow>(`select * from stores where slug = 'demo'`)
  ;[{ id: master }] = await db.query<{ id: string }>(`select id from platform_users where role = 'master_admin' limit 1`)
})

describe('seller’s own domain', () => {
  it('waits for DNS, then works and can become the main address', async () => {
    const d = await addDomain(db, store.id, 'https://Shop.SellerBrand.com/', master)
    expect(d.host).toBe('shop.sellerbrand.com')
    expect(d.status).toBe('verifying')
    expect(d.verification?.records?.[0]).toMatchObject({ type: 'CNAME', name: 'shop' })
    await expect(setPrimaryDomain(db, store.id, d.id, master)).rejects.toThrow(/working/)

    const ready = await addDomain(db, store.id, 'ready.sellerbrand.com', master)
    expect(ready.status).toBe('active')
    await setPrimaryDomain(db, store.id, ready.id, master)
    expect(await storePrimaryHost(db, store)).toBe('ready.sellerbrand.com')
    const primaries = (await listDomains(db, store.id)).filter((x) => x.is_primary)
    expect(primaries.map((x) => x.host)).toEqual(['ready.sellerbrand.com'])
  })

  it('an apex domain asks for an A record', async () => {
    const d = await addDomain(db, store.id, 'sellerbrand.in', master)
    expect(d.verification?.records?.[0]).toMatchObject({ type: 'A', name: '@' })
  })

  it('one domain belongs to one store only', async () => {
    await expect(addDomain(db, store.id, 'shop.sellerbrand.com', master)).rejects.toThrow(/already used/)
  })

  it('removing the main domain gives the platform address back', async () => {
    const [main] = (await listDomains(db, store.id)).filter((x) => x.is_primary && x.kind === 'custom')
    await removeDomain(db, store.id, main.id, master)
    expect(await storePrimaryHost(db, store)).not.toBe('ready.sellerbrand.com')
    const sub = (await listDomains(db, store.id)).find((x) => x.kind === 'subdomain')
    expect(sub?.is_primary).toBe(true)
    // and the host can be used again later
    const again = await addDomain(db, store.id, 'ready.sellerbrand.com', master)
    expect((await checkDomain(db, again.id)).status).toBe('active')
  })
})
