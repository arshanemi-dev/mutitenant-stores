import 'server-only'
import path from 'node:path'

// One small interface over two drivers:
//  • PGlite  — real Postgres in WASM, for local dev and tests (no install needed)
//  • postgres — the normal driver, for Supabase / any Postgres in production
// All SQL is plain text with $1, $2 … parameters, so it runs the same on both.

export type Row = Record<string, any>

export interface Queryable {
  query<T = Row>(text: string, params?: unknown[]): Promise<T[]>
  /** Several statements, no parameters (migrations). */
  exec(text: string): Promise<void>
}

export interface Db extends Queryable {
  kind: 'pglite' | 'postgres'
  tx<T>(fn: (q: Queryable) => Promise<T>): Promise<T>
  close(): Promise<void>
}

// int8 / numeric → JS number (money is paise, always far below 2^53); date → 'YYYY-MM-DD'
const INT8 = 20
const NUMERIC = 1700
const DATE = 1082

export async function openPglite(dataDir: string | 'memory'): Promise<Db> {
  const { PGlite } = await import('@electric-sql/pglite')
  const parsers = { [INT8]: (v: string) => Number(v), [NUMERIC]: (v: string) => Number(v), [DATE]: (v: string) => v }
  const pg = dataDir === 'memory'
    ? await PGlite.create({ parsers })
    : await (async () => {
        const dir = path.resolve(/*turbopackIgnore: true*/ dataDir)
        await (await import('node:fs/promises')).mkdir(dir, { recursive: true })
        return PGlite.create({ dataDir: dir, parsers })
      })()
  const wrap = (q: { query: (t: string, p?: any[]) => Promise<{ rows: any[] }>; exec: (t: string) => Promise<unknown> }): Queryable => ({
    query: async (text, params) => (await q.query(text, params as any[])).rows,
    exec: async (text) => { await q.exec(text) },
  })
  return {
    kind: 'pglite',
    ...wrap(pg),
    tx: (fn) => pg.transaction((tx) => fn(wrap(tx))),
    close: () => pg.close(),
  }
}

export async function openPostgres(url: string): Promise<Db> {
  const postgres = (await import('postgres')).default
  // Encrypt every connection that leaves this machine (Supabase etc.), unless the URL sets ?sslmode= itself.
  const u = new URL(url)
  const local = ['localhost', '127.0.0.1', '::1', '[::1]'].includes(u.hostname)
  const make = () => postgres(url, {
    ...(local || u.searchParams.has('sslmode') ? {} : { ssl: 'require' as const }),
    max: 10,
    prepare: false, // Supabase transaction pooler does not keep prepared statements
    // Supabase's pooler (Supavisor, port 6543) loses the answers to queries sent back-to-back on one
    // connection ("pipelining") in transaction mode: the page hangs forever (seen live — the panel
    // stuck after login, the database waiting in ClientRead). One query per connection at a time.
    max_pipeline: 1,
    // A query with no answer fails (QUERY_TIMEOUT) and the pool reconnects, instead of a page hanging.
    query_timeout: 20,
    // Serverless (Vercel): a connection left idle is silently dropped by the network/pooler, and the
    // next page that reuses it hangs until TCP gives up. Close idle connections early, retire old
    // ones, and fail a bad connect fast so a fresh one is opened instead.
    idle_timeout: 20,
    max_lifetime: 60 * 5,
    connect_timeout: 10,
    types: {
      num: { to: 0, from: [INT8, NUMERIC], serialize: (x: unknown) => String(x), parse: (x: string) => Number(x) },
      day: { to: 0, from: [DATE], serialize: (x: unknown) => String(x), parse: (x: string) => x },
      // The app passes json/jsonb params already as JSON text (JSON.stringify), like PGlite wants.
      // The built-in serializer would stringify them again and save a JSON *string* instead of an object.
      json: { to: 114, from: [114, 3802], serialize: (x: unknown) => (typeof x === 'string' ? x : JSON.stringify(x)), parse: (x: string) => JSON.parse(x) },
    },
  })
  // Vercel freezes a function between requests, so the idle_timeout timer above never runs while
  // frozen. Meanwhile the Supabase pooler silently drops the idle connections, and the first query
  // after waking is written to a dead socket and hangs forever (seen live: login stuck after the
  // OTP). The clock is right after waking, so: idle for a while → throw the old connections away
  // and open fresh ones before the next query. And no query may hang the page: after QUERY_LIMIT
  // the pool is reset and the request fails with a clear error instead.
  const IDLE_RESET_MS = 15_000
  const QUERY_LIMIT_MS = 20_000
  const TX_LIMIT_MS = 60_000 // a transaction (e.g. a big import) may run longer than one query
  let sql = make()
  let active = 0
  let lastUsed = Date.now()
  const reset = () => {
    const old = sql
    sql = make()
    old.end({ timeout: 0 }).catch(() => undefined)
  }
  const client = () => {
    if (active === 0 && Date.now() - lastUsed > IDLE_RESET_MS) reset()
    return sql
  }
  async function guarded<T>(run: (s: ReturnType<typeof make>) => Promise<T>, limitMs = QUERY_LIMIT_MS): Promise<T> {
    const s = client()
    active++
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      return await Promise.race([
        run(s),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            if (sql === s) reset()
            reject(new Error('The database did not answer in time. Please try again.'))
          }, limitMs)
        }),
      ])
    } finally {
      clearTimeout(timer)
      active--
      lastUsed = Date.now()
    }
  }
  const wrap = (s: any): Queryable => ({
    query: async (text, params = []) => [...(await s.unsafe(text, params as any[]))],
    exec: async (text) => { await s.unsafe(text) },
  })
  return {
    kind: 'postgres',
    query: (text, params) => guarded((s) => wrap(s).query(text, params)) as any,
    exec: (text) => guarded((s) => wrap(s).exec(text)),
    tx: (fn) => guarded((s) => s.begin((t: any) => fn(wrap(t))) as Promise<any>, TX_LIMIT_MS),
    close: () => sql.end(),
  }
}

/** Postgres error helpers (both drivers expose `.code`). */
export const pgCode = (e: unknown) => (e as { code?: string } | null)?.code
export const isUniqueViolation = (e: unknown) => pgCode(e) === '23505'
/** '{a,b}' literal for $n::uuid[] / $n::text[] parameters. */
export const pgArray = (items: string[]) => `{${items.map((i) => `"${i.replace(/(["\\])/g, '\\$1')}"`).join(',')}}`
