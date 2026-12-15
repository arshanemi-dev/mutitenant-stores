// Creates the store's categories and puts every product in the right ones, from what each product
// already says about itself: its title and the "Fabric: … Work: … Style: …" lines of its description.
// A product can land in several categories (e.g. Silk + Embroidery + Sequence Work + Full Sleeve).
//
//   npm run categories:assign                        dry run: shows what would happen, changes nothing
//   npm run categories:assign -- --apply             saves it
//   npm run categories:assign -- --store <slug>      another store (default: blousekart)
//   npm run categories:assign -- --min 2             skip a category with fewer products (default 2)
//
// Safe to run again: categories are matched by slug (never doubled) and products only gain
// categories, they never lose ones the seller picked by hand. Reads DATABASE_URL from
// .env.vercel.local (the live database). One transaction: if anything fails, nothing changes.
import postgres from 'postgres'

// Order = order of the chips and sections on the store. `test` sees the title and the
// Fabric/Work/Style lines (never the lining line, which often says "cotton").
const RULES = [
  { name: 'Silk', test: (t) => /\bsilk\b/.test(t) },
  { name: 'Georgette', test: (t) => /georgette/.test(t) },
  { name: 'Cotton', test: (t) => /cotton/.test(t) },
  { name: 'Net', test: (t) => /\bnet\b/.test(t) },
  { name: 'Vichitra', test: (t) => /vichitra/.test(t) },
  { name: 'Jimmy Choo', test: (t) => /jimm?y ?ch(o|u)/.test(t) },
  { name: 'Embroidery', test: (t) => /embroider/.test(t) },
  { name: 'Sequence Work', test: (t) => /sequen|sequin/.test(t) },
  { name: 'Woven & Brocade', test: (t) => /woven|brocade/.test(t) },
  { name: 'Printed', test: (t) => /print/.test(t) },
  { name: 'Zari Work', test: (t) => /zari/.test(t) },
  { name: 'Hakoba', test: (t) => /hakoba/.test(t) },
  { name: 'Full Sleeve', test: (t) => /full ?sleeve/.test(t) },
  { name: 'Sleeveless', test: (t) => /sleeveless/.test(t) },
  { name: 'Designer Blouses', test: (t, title) => /^designer blouse/i.test(title) },
]

const args = process.argv.slice(2)
const opt = (name, d) => { const i = args.indexOf(`--${name}`); return i >= 0 && args[i + 1] ? args[i + 1] : d }
const APPLY = args.includes('--apply')
const STORE = opt('store', 'blousekart').toLowerCase()
const MIN = Math.max(1, Number(opt('min', '2')) || 2)
function fail(msg) { console.error(`\n✖ ${msg}\n`); process.exit(1) }
// Same as lib/shared/text.ts slugify.
const slugify = (s, max = 40) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, max).replace(/-+$/g, '')

const plain = (html) => (html ?? '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ')
/** Title + the Fabric, Work and Style values of the description, lower case. */
function textOf(p) {
  const d = plain(p.description_html)
  const fields = [...d.matchAll(/\b(Fabric|Work|Style)\s*:\s*(.*?)(?=\s+(?:Fabric|Work|Style|Lining[^:]*|Sizes?|Design no|Colou?rs?|Wash[^:]*|Note)\s*:|$)/gi)].map((m) => m[2])
  return `${p.title} ${fields.join(' ')}`.toLowerCase()
}

const url = (process.env.DATABASE_URL ?? '').trim()
if (!url.startsWith('postgres')) fail('DATABASE_URL is missing (it is read from .env.vercel.local)')
const sql = postgres(url, { ssl: /localhost|127\.0\.0\.1/.test(url) ? undefined : 'require', prepare: false, max: 1, onnotice: () => {} })
class DryRun extends Error {}

try {
  const [store] = await sql`select id, name from stores where slug = ${STORE}`
  if (!store) fail(`No store with the slug "${STORE}"`)
  const [{ ok }] = await sql`select to_regclass('public.product_categories') is not null as ok`
  if (!ok) fail('The product_categories table is missing: deploy the app (or run its migrations) first.')

  const products = await sql`select id, title, status, description_html from products where store_id = ${store.id} order by created_at`
  const plan = RULES.map((r) => ({ ...r, slug: slugify(r.name), products: products.filter((p) => r.test(textOf(p), p.title)) }))
  const used = plan.filter((c) => c.products.filter((p) => p.status !== 'archived').length >= MIN)
  const skipped = plan.filter((c) => !used.includes(c) && c.products.length)
  const none = products.filter((p) => p.status !== 'archived' && !used.some((c) => c.products.includes(p)))

  console.log(`\n${store.name} (${STORE}): ${products.length} products\n`)
  for (const c of used) console.log(`  ${c.name.padEnd(18)} ${String(c.products.length).padStart(3)}  ${c.products.slice(0, 6).map((p) => p.title.replace(/ Blouse.*$/, '')).join(' · ')}${c.products.length > 6 ? ' …' : ''}`)
  if (skipped.length) console.log(`\n  Skipped (fewer than ${MIN} live products): ${skipped.map((c) => `${c.name} (${c.products.length})`).join(', ')}`)
  if (none.length) console.log(`\n  ! Live products in no category: ${none.map((p) => p.title).join(', ')}`)

  let created = 0, links = 0
  await sql.begin(async (tx) => {
    const [{ base }] = await tx`select coalesce(max(position) + 1, 0)::int as base from categories where store_id = ${store.id}`
    for (const [i, c] of used.entries()) {
      let [row] = await tx`select id from categories where store_id = ${store.id} and (slug = ${c.slug} or lower(name) = lower(${c.name})) limit 1`
      if (!row) {
        ;[row] = await tx`insert into categories (store_id, name, slug, position) values (${store.id}, ${c.name}, ${c.slug}, ${base + i}) returning id`
        created++
      }
      for (const p of c.products) {
        const r = await tx`insert into product_categories (store_id, product_id, category_id) values (${store.id}, ${p.id}, ${row.id}) on conflict do nothing returning product_id`
        links += r.length
      }
    }
    await tx`insert into audit_log (actor_type, action, store_id, target_type, target_id, after)
             values ('system', 'category.auto_assign', ${store.id}, 'store', ${store.id}, ${tx.json({ via: 'scripts/assign-categories.mjs', created, links, categories: used.map((c) => c.name) })})`
    if (!APPLY) throw new DryRun()
  }).catch((e) => { if (!(e instanceof DryRun)) throw e })

  console.log(`\n${APPLY ? '✔ Saved' : 'Dry run (nothing saved)'}: ${created} new categor${created === 1 ? 'y' : 'ies'}, ${links} product placements.`)
  if (!APPLY) console.log('  Run again with --apply to save.')
  console.log('')
} finally {
  await sql.end()
}
