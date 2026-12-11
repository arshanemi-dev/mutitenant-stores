import 'server-only'
import { getDb, type Db } from './db'
import { requireStoreAdmin, type PanelUser } from './auth/guards'
import { getCompany, getStoreSettings, type StoreRow } from './repos/stores'
import type { QuoteCtx } from './repos/quotes'

// Every /api/admin/[store]/* handler starts here: the admin must own the store (else 404).
export type StoreCtx<P = object> = { params: Promise<{ store: string } & P> }

export async function adminCtx<P>(ctx: StoreCtx<P>): Promise<{ db: Db; user: PanelUser; store: StoreRow; params: { store: string } & P }> {
  const params = await ctx.params
  const { user, store } = await requireStoreAdmin(params.store)
  return { db: await getDb(), user, store, params }
}

/** Store, settings and company — what the order (quote / invoice) functions need. */
export async function quoteCtx(db: Db, store: StoreRow): Promise<QuoteCtx> {
  const [settings, company] = await Promise.all([getStoreSettings(db, store), getCompany(db, store.admin_id)])
  return { store, settings, company: company! }
}
