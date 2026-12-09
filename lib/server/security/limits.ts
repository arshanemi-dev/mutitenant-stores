import 'server-only'
import { ApiError } from '../api'
import type { Queryable } from '../db'

// Fixed-window rate limits kept in the database, so every server copy shares the same count
// (the reference app counted in memory per copy). Fails CLOSED: if the DB errors, the request stops.

export async function rateLimit(q: Queryable, key: string, limit: number, windowSeconds: number, message?: string) {
  const windowStart = new Date(Math.floor(Date.now() / (windowSeconds * 1000)) * windowSeconds * 1000)
  const [row] = await q.query<{ count: number }>(
    `insert into rate_limits (key, window_start, count) values ($1, $2, 1)
     on conflict (key, window_start) do update set count = rate_limits.count + 1
     returning count`,
    [key, windowStart.toISOString()],
  )
  if (row.count > limit) {
    const retry = Math.ceil((windowStart.getTime() + windowSeconds * 1000 - Date.now()) / 1000)
    throw new ApiError(429, message ?? 'Too many tries. Please wait a little and try again.', `retry-${retry}`)
  }
}

export async function audit(
  q: Queryable,
  e: { actorType: 'master' | 'admin' | 'customer' | 'system'; actorId?: string | null; storeId?: string | null;
    action: string; targetType?: string; targetId?: string; before?: unknown; after?: unknown; ip?: string },
) {
  await q.query(
    `insert into audit_log (actor_type, actor_id, store_id, action, target_type, target_id, before, after, ip)
     values ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9)`,
    [e.actorType, e.actorId ?? null, e.storeId ?? null, e.action, e.targetType ?? null, e.targetId ?? null,
      e.before === undefined ? null : JSON.stringify(e.before), e.after === undefined ? null : JSON.stringify(e.after), e.ip ?? null],
  )
}
