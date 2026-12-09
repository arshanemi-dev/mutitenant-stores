import 'server-only'
import { headers } from 'next/headers'
import { ApiError } from './api'
import { getDb } from './db'
import { readSession } from './auth/sessions'
import { getStorefront, type Storefront } from './repos/stores'
import type { CustomerRow } from './repos/customers'

// Storefront helpers. The store comes from the Host header (the proxy already sent only store
// hosts here); the customer comes from the store's own session cookie.

export async function requestHost() {
  const h = await headers()
  return (h.get('host') ?? '').toLowerCase()
}

/** For /api/store/* routes. */
export async function apiStorefront(): Promise<Storefront> {
  const sf = await getStorefront(await requestHost())
  if (!sf || sf.store.status === 'suspended') throw new ApiError(404, 'Store not found')
  return sf
}

export async function currentCustomer(storeId: string): Promise<CustomerRow | null> {
  const db = await getDb()
  const s = await readSession(db, 'customer', storeId)
  if (!s) return null
  const [c] = await db.query<CustomerRow>(`select * from customers where store_id = $1 and id = $2 and status = 'active'`, [storeId, s.subject_id])
  return c ?? null
}

export async function requireCustomer(storeId: string): Promise<CustomerRow> {
  const c = await currentCustomer(storeId)
  if (!c) throw new ApiError(401, 'Please log in with your mobile number or email')
  return c
}
