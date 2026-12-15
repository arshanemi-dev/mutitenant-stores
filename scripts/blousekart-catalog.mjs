// Blousekart catalog clean-up, in one go:
//   1. Categories: creates the category tree below (parent → children). Safe to run again: a
//      category with the same slug is updated (name, parent, order), never duplicated.
//   2. Sizes: every product of the store (archived ones too) ends up with ONE size, "Free Size".
//      - A product with a Size level: under each colour the size items are merged into one item
//        named "Free Size". The kept item is the one that is already "Free Size", else the one most
//        used by orders, else the first. Its SKU becomes e.g. 1018-BLACK-36 → 1018-BLACK-FS.
//        Stock: the largest stock of the merged sizes (--stock sum adds them up instead).
//        Price: the kept item's price; it is reported when the merged sizes had different prices.
//        Order lines that pointed at a removed size now point at the Free Size item, so confirming
//        or cancelling those orders still moves stock. Pending orders also show "<Colour> / Free Size".
//      - A product with no Size level gets one as its last level, holding a single "Free Size" item
//        (it takes over the SKU, stock and price of the item above it). Photos stay where they are.
//   Colours and photos are never touched (photos belong to the colours).
//
//   npm run catalog:blousekart                     dry run: does everything, prints it, then undoes it
//   npm run catalog:blousekart -- --apply          saves the changes
//   npm run catalog:blousekart -- --stock sum      Free Size stock = all sizes added up (default: largest)
//   npm run catalog:blousekart -- --store <slug>   another store (default: blousekart)
//   npm run catalog:blousekart -- --skip-categories / --skip-sizes
//
// Reads DATABASE_URL from .env.vercel.local (the live database). Everything runs in one transaction:
// if anything fails, nothing is changed. Product editors that are open while it runs will be asked
// to reload (products.updated_at changes).
import postgres from 'postgres'

const CATEGORIES = [
  { name: 'Fabrics', children: ['Banarasi Silk', 'Organza', 'Jimmy Choo', 'Net', 'Pure Silk', 'Cotton', 'Hakoba', 'Georgette', 'Lycra'] },
  { name: 'Embroidery & Sequence Work Types', children: ['All-Over Sequin Work', 'Zari Work', 'Zardozi Work', 'Maggam Work', 'Mirror Work', 'Thread Embroidery', 'Chikankari Work', 'Bead & Stone Work'] },
  { name: 'Occasions', children: ['Bridal & Wedding Wear', 'Festive & Traditional Wear', 'Party & Reception Wear', 'Daily & Office Wear'] },
]
const FREE_SIZE = 'Free Size'
const FREE_SKU = 'FS'

const args = process.argv.slice(2)
const flag = (name) => args.includes(`--${name}`)
const opt = (name, d) => { const i = args.indexOf(`--${name}`); return i >= 0 && args[i + 1] ? args[i + 1] : d }
const APPLY = flag('apply')
const STORE = opt('store', 'blousekart').toLowerCase()
const STOCK_MODE = opt('stock', 'max')
if (!['max', 'sum'].includes(STOCK_MODE)) fail('--stock must be max or sum')

function fail(msg) { console.error(`\n✖ ${msg}\n`); process.exit(1) }
// Same as lib/shared/text.ts slugify.
const slugify = (s, max = 60) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, max).replace(/-+$/g, '')
const isSizeLevel = (l) => l.kind === 'size' || /size/i.test(l.name)
const isFree = (v) => v.trim().toLowerCase() === FREE_SIZE.toLowerCase()
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const url = (process.env.DATABASE_URL ?? '').trim()
if (!url.startsWith('postgres')) fail('DATABASE_URL is missing (it is read from .env.vercel.local)')
const sql = postgres(url, { ssl: /localhost|127\.0\.0\.1/.test(url) ? undefined : 'require', prepare: false, max: 1, onnotice: () => {} })

class DryRun extends Error {}
const report = { categories: { created: [], updated: [], same: 0 }, products: 0, alreadyFree: 0, merged: 0, removedItems: 0,
  addedLevel: 0, repointedLines: 0, relabelledLines: 0, priceWarnings: [], skipped: [] }

async function ensureCategories(tx, storeId) {
  for (const [pi, group] of CATEGORIES.entries()) {
    const parentId = await upsertCategory(tx, storeId, group.name, null, pi)
    for (const [ci, child] of group.children.entries()) await upsertCategory(tx, storeId, child, parentId, ci)
  }
}

async function upsertCategory(tx, storeId, name, parentId, position) {
  const slug = slugify(name)
  const [hit] = await tx`select id, name, parent_id, position from categories where store_id = ${storeId} and slug = ${slug}`
  if (!hit) {
    const [row] = await tx`insert into categories (store_id, parent_id, name, slug, position) values (${storeId}, ${parentId}, ${name}, ${slug}, ${position}) returning id`
    report.categories.created.push(parentId ? `  ${name}` : name)
    return row.id
  }
  if (hit.name !== name || hit.parent_id !== parentId || hit.position !== position) {
    await tx`update categories set name = ${name}, parent_id = ${parentId}, position = ${position} where id = ${hit.id}`
    report.categories.updated.push(name)
  } else report.categories.same++
  return hit.id
}

// A SKU no other item of the store uses (the kept item's own SKU is free to reuse).
async function freeSku(tx, storeId, wanted, keeperId, productSku) {
  for (let i = 0; i < 50; i++) {
    const sku = i ? `${wanted}-${i + 1}` : wanted
    if (sku.toUpperCase() === productSku.toUpperCase()) continue
    const [taken] = await tx`select 1 from product_nodes where store_id = ${storeId} and upper(sku) = upper(${sku}) and id is distinct from ${keeperId}::uuid
      union all select 1 from products where store_id = ${storeId} and upper(sku) = upper(${sku}) limit 1`
    if (!taken) return sku
  }
  throw new Error(`No free SKU for ${wanted}`)
}

// "<Colour> / Free Size" for the given node (values from level 1 down).
async function labelOf(tx, nodeId) {
  const rows = await tx`with recursive up as (select id, parent_id, depth, value from product_nodes where id = ${nodeId}
    union all select n.id, n.parent_id, n.depth, n.value from product_nodes n join up on n.id = up.parent_id) select value from up order by depth`
  return rows.map((r) => r.value).join(' / ')
}

async function moveOrderLines(tx, storeId, fromIds, toId) {
  if (!fromIds.length) return
  const moved = await tx`update order_items set node_id = ${toId} where store_id = ${storeId} and node_id = any(${fromIds}::uuid[]) returning order_id`
  report.repointedLines += moved.length
}

async function relabelPending(tx, storeId, nodeId) {
  const label = await labelOf(tx, nodeId)
  const rows = await tx`update order_items i set variant_label = ${label} from orders o
    where o.id = i.order_id and o.store_id = ${storeId} and o.status = 'pending' and i.store_id = ${storeId} and i.node_id = ${nodeId}
      and i.variant_label is distinct from ${label} returning i.id`
  report.relabelledLines += rows.length
}

async function stockMovement(tx, storeId, productId, nodeId, before, after, note) {
  const delta = (after ?? 0) - (before ?? 0)
  if (delta === 0 || after === null) return
  await tx`insert into inventory_movements (store_id, product_id, node_id, delta, reason, ref_type, note, stock_after)
    values (${storeId}, ${productId}, ${nodeId}, ${delta}, 'correction', 'script', ${note}, ${after})`
}

// Product with a Size level that is its last level: one Free Size item under each parent.
async function mergeSizes(tx, storeId, p, sizeDepth) {
  const nodes = await tx`select n.id, n.parent_id, n.value, n.sku, n.price_paise, n.stock, n.is_active, n.position,
      (select count(*) from order_items oi where oi.store_id = ${storeId} and oi.node_id = n.id)::int as used
    from product_nodes n where n.store_id = ${storeId} and n.product_id = ${p.id} and n.depth = ${sizeDepth} order by n.position, n.value`
  const groups = new Map()
  for (const n of nodes) groups.set(n.parent_id ?? 'root', [...(groups.get(n.parent_id ?? 'root') ?? []), n])
  let changed = false
  for (const items of groups.values()) {
    if (items.length === 1 && isFree(items[0].value) && items[0].value === FREE_SIZE) continue
    changed = true
    const keeper = items.find((n) => isFree(n.value)) ?? [...items].sort((a, b) => b.used - a.used || a.position - b.position)[0]
    const others = items.filter((n) => n.id !== keeper.id)
    const prices = new Set(items.map((n) => n.price_paise === null ? 'base' : String(n.price_paise)))
    if (prices.size > 1) report.priceWarnings.push(`${p.sku} ${p.title}: sizes had different prices (${[...prices].join(', ')}); kept ${keeper.value}'s`)
    const stocks = items.map((n) => n.stock).filter((s) => s !== null)
    const stock = stocks.length ? (STOCK_MODE === 'sum' ? stocks.reduce((a, b) => a + b, 0) : Math.max(...stocks)) : 0
    // 1018-BLACK-36 → 1018-BLACK-FS. An item already named Free Size keeps its SKU.
    const wanted = keeper.sku && isFree(keeper.value) ? keeper.sku
      : `${keeper.sku ? keeper.sku.replace(new RegExp(`-${escapeRe(keeper.value.trim())}$`, 'i'), '') : p.sku}-${FREE_SKU}`

    await moveOrderLines(tx, storeId, others.map((n) => n.id), keeper.id)
    if (others.length) await tx`delete from product_nodes where store_id = ${storeId} and id = any(${others.map((n) => n.id)}::uuid[])`
    const sku = await freeSku(tx, storeId, wanted, keeper.id, p.sku)
    await tx`update product_nodes set value = ${FREE_SIZE}, sku = ${sku}, stock = ${stock}, is_active = ${items.some((n) => n.is_active)}, position = 0
      where store_id = ${storeId} and id = ${keeper.id}`
    await stockMovement(tx, storeId, p.id, keeper.id, keeper.stock, stock, `Sizes ${items.map((n) => n.value).join(', ')} merged into ${FREE_SIZE}`)
    await relabelPending(tx, storeId, keeper.id)
    report.removedItems += others.length
  }
  return changed
}

// Product without a Size level: add one as the last level, one Free Size item under each current item.
async function addSizeLevel(tx, storeId, p, levels) {
  const depth = levels.length + 1
  if (depth > 3) { report.skipped.push(`${p.sku} ${p.title}: already has 3 levels, no room for Size`); return false }
  await tx`insert into product_levels (store_id, product_id, depth, name, kind) values (${storeId}, ${p.id}, ${depth}, 'Size', 'size')`
  if (!levels.length) {
    // A simple product: Free Size becomes its only item, and its photos move onto that item.
    const [n] = await tx`insert into product_nodes (store_id, product_id, parent_id, depth, value, sku, stock, position)
      values (${storeId}, ${p.id}, null, 1, ${FREE_SIZE}, ${await freeSku(tx, storeId, `${p.sku}-${FREE_SKU}`, null, p.sku)}, ${p.stock ?? 0}, 0) returning id`
    await tx`update product_images set gallery_id = ${n.id} where store_id = ${storeId} and product_id = ${p.id} and gallery_id = ${p.id}`
    await tx`update products set stock = null where store_id = ${storeId} and id = ${p.id}`
    await tx`update order_items set node_id = ${n.id} where store_id = ${storeId} and product_id = ${p.id} and node_id is null`
    await relabelPending(tx, storeId, n.id)
    return true
  }
  const leaves = await tx`select id, sku, stock, price_paise, is_active from product_nodes n where n.store_id = ${storeId} and n.product_id = ${p.id} and n.depth = ${levels.length}`
  for (const leaf of leaves) {
    const sku = leaf.sku ?? `${p.sku}-${FREE_SKU}`
    // The item above stops being sellable: its SKU and stock move down to Free Size.
    await tx`update product_nodes set sku = null, stock = null where id = ${leaf.id}`
    const [n] = await tx`insert into product_nodes (store_id, product_id, parent_id, depth, value, sku, stock, is_active, position)
      values (${storeId}, ${p.id}, ${leaf.id}, ${depth}, ${FREE_SIZE}, ${await freeSku(tx, storeId, sku, null, p.sku)}, ${leaf.stock ?? 0}, ${leaf.is_active}, 0) returning id`
    await moveOrderLines(tx, storeId, [leaf.id], n.id)
    await relabelPending(tx, storeId, n.id)
  }
  return true
}

async function freeSizeEverywhere(tx, storeId) {
  const products = await tx`select id, sku, title, stock from products where store_id = ${storeId} order by position, created_at`
  for (const p of products) {
    report.products++
    const levels = await tx`select depth, name, kind from product_levels where store_id = ${storeId} and product_id = ${p.id} order by depth`
    const size = levels.find(isSizeLevel)
    let changed
    if (!size) {
      changed = await addSizeLevel(tx, storeId, p, levels)
      if (changed) report.addedLevel++
    } else if (size.depth !== levels.length) {
      report.skipped.push(`${p.sku} ${p.title}: Size is level ${size.depth} of ${levels.length}, not the last — left as it is`)
      continue
    } else {
      if (size.name !== 'Size' || size.kind !== 'size') await tx`update product_levels set name = 'Size', kind = 'size' where store_id = ${storeId} and product_id = ${p.id} and depth = ${size.depth}`
      changed = await mergeSizes(tx, storeId, p, size.depth)
      if (changed) report.merged++
    }
    if (changed) await tx`update products set updated_at = now() where id = ${p.id}`
    else report.alreadyFree++
  }
}

try {
  const [store] = await sql`select id, name, slug from stores where lower(slug) = ${STORE}`
  if (!store) fail(`Store "${STORE}" not found`)
  console.log(`\n${APPLY ? 'APPLYING to' : 'DRY RUN on'} store "${store.name}" (${store.slug}) — Free Size stock: ${STOCK_MODE === 'sum' ? 'all sizes added up' : 'largest of the sizes'}\n`)

  await sql.begin(async (tx) => {
    if (!flag('skip-categories')) await ensureCategories(tx, store.id)
    if (!flag('skip-sizes')) await freeSizeEverywhere(tx, store.id)
    await tx`insert into audit_log (actor_type, store_id, action, target_type, after)
      values ('system', ${store.id}, 'catalog.script', 'store', ${sql.json({ script: 'blousekart-catalog', stock: STOCK_MODE, ...report })})`
    // Every check: the remaining sizes per product must all be Free Size.
    const [bad] = await tx`select count(*)::int as n from product_nodes n join product_levels l on l.product_id = n.product_id and l.depth = n.depth
      where n.store_id = ${store.id} and l.kind = 'size' and n.value <> ${FREE_SIZE}`
    if (!flag('skip-sizes') && bad.n) throw new Error(`${bad.n} size items are still not Free Size`)
    const [dangling] = await tx`select count(*)::int as n from order_items i where i.store_id = ${store.id} and i.node_id is not null
      and not exists (select 1 from product_nodes n where n.id = i.node_id)`
    report.danglingOrderLines = dangling.n
    if (!APPLY) throw new DryRun()
  })
  print()
  console.log('\n✔ Saved.\n')
} catch (e) {
  if (e instanceof DryRun) {
    print()
    console.log('\nDry run: nothing was saved. Run again with --apply to save.\n')
  } else {
    console.error('\n✖ Failed, nothing was changed:', e.message, '\n')
    process.exitCode = 1
  }
} finally {
  await sql.end()
}

function print() {
  const c = report.categories
  console.log(`Categories: ${c.created.length} created, ${c.updated.length} updated, ${c.same} already right`)
  if (c.created.length) console.log(c.created.map((n) => `  + ${n}`).join('\n'))
  if (c.updated.length) console.log(c.updated.map((n) => `  ~ ${n}`).join('\n'))
  if (flag('skip-sizes')) return
  console.log(`\nProducts: ${report.products} checked`)
  console.log(`  ${report.merged} had their sizes merged into ${FREE_SIZE} (${report.removedItems} size items removed)`)
  console.log(`  ${report.addedLevel} got a new Size level with ${FREE_SIZE}`)
  console.log(`  ${report.alreadyFree} were already ${FREE_SIZE} only`)
  console.log(`Order lines: ${report.repointedLines} moved to their ${FREE_SIZE} item, ${report.relabelledLines} pending lines relabelled; ${report.danglingOrderLines ?? '?'} point at a missing item (old, from before)`)
  for (const w of report.priceWarnings) console.log(`  ! ${w}`)
  for (const s of report.skipped) console.log(`  - skipped ${s}`)
}
