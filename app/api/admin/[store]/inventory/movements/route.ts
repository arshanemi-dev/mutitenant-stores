import { z } from 'zod'
import { route } from '@/lib/server/api'
import { adminCtx, type StoreCtx } from '@/lib/server/adminRoute'
import { listMovements } from '@/lib/server/repos/inventory'

const uuid = z.uuid()

/** Stock history of one item (or the latest changes in the store). */
export const GET = route<StoreCtx>(async (req, ctx) => {
  const { db, store } = await adminCtx(ctx)
  const sp = req.nextUrl.searchParams
  const productId = sp.get('productId')
  const nodeId = sp.get('nodeId')
  const ok = (v: string | null) => v === null || uuid.safeParse(v).success
  if (!ok(productId) || !(nodeId === null || nodeId === '' || ok(nodeId))) return { moves: [] }
  return { moves: await listMovements(db, store.id, { productId: productId ?? undefined, nodeId: productId ? (nodeId || null) : undefined, limit: 50 }) }
})
