import { beforeAll, describe, expect, it } from 'vitest'

// The seller changes their own company address from Settings → Store details.

import { openPglite, type Db } from '@/lib/server/db/driver'
import { migrate } from '@/lib/server/db/migrate'
import { seedDemoIfEmpty } from '@/lib/server/db/seed'
import { updateOwnAddress } from '@/lib/server/repos/users'
import { getCompany, type StoreRow } from '@/lib/server/repos/stores'
import { addressSchema } from '@/lib/shared/schemas'

let db: Db
let store: StoreRow

beforeAll(async () => {
  db = await openPglite('memory')
  await migrate(db)
  await seedDemoIfEmpty(db)
  ;[store] = await db.query<StoreRow>(`select * from stores where slug = 'demo'`)
})

describe('seller changes the company address', () => {
  it('saves the new address and logs it; name and GSTIN stay', async () => {
    const before = (await getCompany(db, store.admin_id))!
    const input = addressSchema.parse({ address1: '12, Ring Road', address2: 'Near Textile Market', city: 'Surat', stateCode: before.stateCode, pincode: '395002' })
    await updateOwnAddress(db, store.admin_id, input)
    const after = (await getCompany(db, store.admin_id))!
    expect(after).toMatchObject({ address1: '12, Ring Road', address2: 'Near Textile Market', city: 'Surat', pincode: '395002', companyName: before.companyName, gstin: before.gstin })
    const [{ n }] = await db.query<{ n: number }>(`select count(*)::int as n from audit_log where action = 'admin.address_update' and actor_id = $1`, [store.admin_id])
    expect(n).toBe(1)
  })

  it('keeps the state of the GSTIN', async () => {
    const c = (await getCompany(db, store.admin_id))!
    if (!c.gstin) return
    const other = c.stateCode === '27' ? '24' : '27'
    await expect(updateOwnAddress(db, store.admin_id, addressSchema.parse({ address1: 'X', city: 'Mumbai', stateCode: other, pincode: '400001' }))).rejects.toThrow(/another state/)
    expect((await getCompany(db, store.admin_id))!.stateCode).toBe(c.stateCode)
  })

  it('without a GSTIN the state can change', async () => {
    await db.query('update admin_profiles set gstin = null where user_id = $1', [store.admin_id])
    await updateOwnAddress(db, store.admin_id, addressSchema.parse({ address1: 'MG Road', city: 'Mumbai', stateCode: '27', pincode: '400001' }))
    expect((await getCompany(db, store.admin_id))!.stateCode).toBe('27')
  })
})
