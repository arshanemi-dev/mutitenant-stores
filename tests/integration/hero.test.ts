import { beforeAll, describe, expect, it } from 'vitest'

// Home page hero settings, against a real (in-memory) Postgres running the production migrations.

import { openPglite, type Db } from '@/lib/server/db/driver'
import { migrate } from '@/lib/server/db/migrate'
import { seedDemoIfEmpty } from '@/lib/server/db/seed'
import { saveSettings, settingsPatchSchema } from '@/lib/server/repos/settings'
import { getStoreSettings, type StoreRow } from '@/lib/server/repos/stores'
import sharp from 'sharp'
import { removeHero, saveHero } from '@/lib/server/storage'
import { fileFromUrl, getFile } from '@/lib/server/storage/providers'

let db: Db
let store: StoreRow
const ACTOR = '00000000-0000-4000-8000-000000000001'

beforeAll(async () => {
  db = await openPglite('memory')
  await migrate(db)
  await seedDemoIfEmpty(db)
  ;[store] = await db.query<StoreRow>(`select * from stores where slug = 'demo'`)
})

const profilePatch = (data: Record<string, unknown>) => settingsPatchSchema.parse({ section: 'profile', data: { storeName: store.name, ...data } })

describe('home page hero', () => {
  it('is shown, with the highlight lines, until the seller changes it', async () => {
    const parsed = profilePatch({}) // old stores have no hero settings: defaults keep today's look
    expect(parsed.section === 'profile' && parsed.data.heroShow).toBe(true)
    expect(parsed.section === 'profile' && parsed.data.heroPoints).toBe(true)
    expect(parsed.section === 'profile' && parsed.data.heroText).toBe(true)
  })

  it('saves show/hide and keeps the uploaded photo when the form is saved', async () => {
    await db.query(`insert into storage_objects (store_id, provider, object_key, bytes, kind, status) values ($1, 'local', 'h/x-2000.webp', 10, 'hero', 'stored')`, [store.id])
    await db.query(`update store_settings set profile = profile || '{"heroImageUrl":"/media/h/x-2000.webp","heroImageSmallUrl":"/media/h/x-1000.webp"}'::jsonb where store_id = $1`, [store.id])

    await saveSettings(db, store, profilePatch({ bannerTitle: 'Festive sale', heroShow: false, heroPoints: false, heroText: false, heroImageFocus: 'top' }), ACTOR)
    const { profile } = await getStoreSettings(db, store)
    expect(profile).toMatchObject({ bannerTitle: 'Festive sale', heroShow: false, heroPoints: false, heroText: false, heroImageFocus: 'top', heroImageUrl: '/media/h/x-2000.webp', heroImageSmallUrl: '/media/h/x-1000.webp' })
  })

  it('uploads a photo in 2 sizes that /media can serve, and replaces the old one', async () => {
    const png = await sharp({ create: { width: 2400, height: 900, channels: 3, background: '#a33' } }).png().toBuffer()
    const first = await saveHero(db, store, png)
    const second = await saveHero(db, store, png)
    for (const url of [second.url, second.smallUrl]) {
      const file = fileFromUrl(url)
      expect(file).not.toBeNull() // the /media route accepts the key
      expect((await getFile(file!)).byteLength).toBeGreaterThan(100)
    }
    expect(fileFromUrl(second.smallUrl)!.key).toMatch(/-1000\.webp$/)
    await expect(getFile(fileFromUrl(first.url)!)).rejects.toThrow() // the replaced photo is gone from disk
    const { profile } = await getStoreSettings(db, store)
    expect(profile.heroImageUrl).toBe(second.url)
    expect(profile.bannerTitle).toBe('Festive sale') // other settings untouched
    const [{ n }] = await db.query<{ n: number }>(`select count(*)::int as n from storage_objects where store_id = $1 and kind = 'hero' and status = 'stored'`, [store.id])
    expect(n).toBe(2)
  })

  it('removing the photo frees its files and keeps the other settings', async () => {
    await removeHero(db, store.id)
    const { profile } = await getStoreSettings(db, store)
    expect(profile.heroImageUrl).toBeUndefined()
    expect(profile.heroImageSmallUrl).toBeUndefined()
    expect(profile.bannerTitle).toBe('Festive sale')
    const [{ n }] = await db.query<{ n: number }>(`select count(*)::int as n from storage_objects where store_id = $1 and kind = 'hero' and status = 'stored'`, [store.id])
    expect(n).toBe(0)
  })
})
