import 'server-only'
import { createHash } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import type { Db } from './driver'

// Versioned, recorded migrations (plans/03-database.md#migrations). The reference app pasted
// SQL into the Supabase editor by hand with no record — here every file is applied once,
// in order, inside a transaction, and its checksum is stored so edited files are noticed.

const ROOT = path.join(process.cwd(), 'db')

export async function migrate(db: Db, groups: Array<'platform' | 'store'> = ['platform', 'store']) {
  await db.exec(`create table if not exists _platform_migrations (
    version text primary key, checksum text not null, applied_at timestamptz not null default now())`)
  const done = new Map((await db.query<{ version: string; checksum: string }>('select version, checksum from _platform_migrations'))
    .map((r) => [r.version, r.checksum]))

  for (const group of groups) {
    const files = (await readdir(path.join(ROOT, group))).filter((f) => f.endsWith('.sql')).sort()
    for (const file of files) {
      const version = `${group}/${file}`
      const sql = await readFile(path.join(ROOT, group, file), 'utf8')
      const checksum = createHash('sha256').update(sql).digest('hex')
      const seen = done.get(version)
      if (seen) {
        if (seen !== checksum) console.warn(`[migrate] ${version} changed after it was applied — add a new migration instead`)
        continue
      }
      await db.tx(async (q) => {
        await q.exec(sql)
        await q.query('insert into _platform_migrations (version, checksum) values ($1, $2)', [version, checksum])
      })
      console.info(`[migrate] applied ${version}`)
    }
  }
}
