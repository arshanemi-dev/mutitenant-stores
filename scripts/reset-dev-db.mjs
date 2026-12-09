// Deletes the local dev database and uploaded photos. The next `npm run dev` makes fresh demo data.
// Stop the dev server first (PGlite keeps the database files open).
import { rmSync } from 'node:fs'

for (const dir of ['.data/pglite', '.data/uploads']) {
  rmSync(dir, { recursive: true, force: true })
  console.log(`removed ${dir}`)
}
