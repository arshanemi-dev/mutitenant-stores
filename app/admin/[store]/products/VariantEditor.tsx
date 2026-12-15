'use client'

import { useState } from 'react'
import { ArrowDown, ArrowUp, Layers, Plus, Trash2, X } from 'lucide-react'
import { cn } from '@/lib/shared/cn'
import { formatINR, paiseToInput, toPaise } from '@/lib/shared/money'
import { autoSku, effectivePrice, indexNodes, type TreeNode } from '@/lib/shared/priceTree'
import { Button } from '@/components/ui/Button'
import { Switch } from '@/components/ui/Switch'
import { ColorGallery, PendingGallery, type GalleryImage, type PendingPhoto } from './ColorGallery'

export type Level = { name: string; kind: 'color' | 'size' | 'other' }
const KIND_FOR_DEPTH: Level['kind'][] = ['color', 'size', 'other']
const DEFAULT_NAME = ['Color', 'Size', 'Fabric']
const SWATCHES = ['#111827', '#F5F5F0', '#9B111E', '#2643A6', '#046307', '#C9971C', '#7FB3D5', '#8E2443', '#F472B6', '#6B7B3A']

const newId = () => crypto.randomUUID()
const parseList = (s: string) => [...new Set(s.split(/[,\n]/).map((x) => x.trim()).filter(Boolean))].map((x) => x.slice(0, 40))

/** Leaves get an automatic SKU (editable). Keeps SKUs unique by adding -2, -3… */
export function fillSkus(nodes: TreeNode[], productSku: string, depth: number): TreeNode[] {
  if (!depth) return nodes
  const { byId } = indexNodes(nodes)
  const used = new Set(nodes.filter((n) => n.depth === depth && n.sku).map((n) => n.sku!.toUpperCase()))
  return nodes.map((n) => {
    if (n.depth !== depth) return { ...n, sku: null, stock: null }
    if (n.sku) return n
    const path: string[] = []
    for (let c: TreeNode | undefined = n; c; c = c.parentId ? byId.get(c.parentId) : undefined) path.unshift(c.value)
    let sku = autoSku(productSku || 'SKU', path)
    for (let i = 2; used.has(sku); i++) sku = `${autoSku(productSku || 'SKU', path).slice(0, 44)}-${i}`
    used.add(sku)
    return { ...n, sku, stock: n.stock ?? 0 }
  })
}

export function VariantEditor({ levels, setLevels, nodes, setNodes, basePricePaise, productSku, storeSlug, productId, savedNodeIds, images, setImages, pending, setPending }: {
  levels: Level[]; setLevels: (l: Level[]) => void; nodes: TreeNode[]; setNodes: (fn: (n: TreeNode[]) => TreeNode[]) => void
  basePricePaise: number; productSku: string; storeSlug: string; productId: string | null; savedNodeIds: Set<string>
  images: GalleryImage[]; setImages: (fn: (i: GalleryImage[]) => GalleryImage[]) => void
  /** Photos picked for colours not saved yet; they upload on Create / Save. */
  pending: PendingPhoto[]; setPending: (fn: (p: PendingPhoto[]) => PendingPhoto[]) => void
}) {
  // Not saved yet (new product, or a colour just added): pick photos now, they upload on save.
  const pendingGallery = (galleryId: string, label: string) => (
    <PendingGallery galleryId={galleryId} label={label} copied={images.filter((i) => i.galleryId === galleryId)} photos={pending.filter((p) => p.galleryId === galleryId)}
      onAdd={(add) => setPending((all) => [...all, ...add])}
      onRemove={(key) => setPending((all) => all.filter((p) => { if (p.key === key) URL.revokeObjectURL(p.url); return p.key !== key }))} />
  )
  const [newLevelValues, setNewLevelValues] = useState('')
  const [addingLevel, setAddingLevel] = useState(false)
  const { byId, children } = indexNodes(nodes)
  const depth = levels.length
  const roots = children.get(null) ?? []

  const update = (id: string, patch: Partial<TreeNode>) => setNodes((all) => all.map((n) => (n.id === id ? { ...n, ...patch } : n)))
  const remove = (id: string) => setNodes((all) => {
    const gone = new Set([id])
    let grew = true
    while (grew) { grew = false; for (const n of all) if (n.parentId && gone.has(n.parentId) && !gone.has(n.id)) { gone.add(n.id); grew = true } }
    return all.filter((n) => !gone.has(n.id))
  })
  const move = (id: string, dir: -1 | 1) => setNodes((all) => {
    const me = all.find((n) => n.id === id)!
    const sibs = all.filter((n) => n.parentId === me.parentId).sort((a, b) => a.position - b.position)
    const i = sibs.findIndex((s) => s.id === id)
    const j = i + dir
    if (j < 0 || j >= sibs.length) return all
    const [a, b] = [sibs[i], sibs[j]]
    return all.map((n) => (n.id === a.id ? { ...n, position: b.position } : n.id === b.id ? { ...n, position: a.position } : n))
  })

  /** Add values under one parent (or at the top). New level-1 values copy the sizes of the first one. */
  const addValues = (parentId: string | null, d: number, values: string[], colorHex?: string) => setNodes((all) => {
    const sibs = all.filter((n) => n.parentId === parentId)
    const have = new Set(sibs.map((s) => s.value.toLowerCase()))
    let pos = sibs.reduce((m, s) => Math.max(m, s.position + 1), 0)
    const added: TreeNode[] = []
    for (const v of values) {
      if (have.has(v.toLowerCase())) continue
      have.add(v.toLowerCase())
      const kind = levels[d - 1]?.kind
      const node: TreeNode = { id: newId(), parentId, depth: d, value: v, colorHex: kind === 'color' ? colorHex ?? SWATCHES[(pos + added.length) % SWATCHES.length] : null, pricePaise: null, isActive: true, position: pos++, sku: null, stock: null }
      added.push(node)
      // Copy the structure under the first sibling (e.g. its sizes) so a new colour is ready at once.
      const template = sibs.sort((a, b) => a.position - b.position)[0]
      if (template && d < depth) {
        const copy = (fromParent: string, toParent: string) => {
          for (const c of all.filter((n) => n.parentId === fromParent)) {
            const id = newId()
            added.push({ ...c, id, parentId: toParent, pricePaise: null, sku: null, stock: c.depth === depth ? 0 : null })
            copy(c.id, id)
          }
        }
        copy(template.id, node.id)
      }
    }
    return [...all, ...added]
  })

  /** "Add S, M, L to every colour" */
  const addEverywhere = (d: number, values: string[]) => setNodes((all) => {
    const parents = all.filter((n) => n.depth === d - 1)
    const out = [...all]
    for (const p of parents) {
      const sibs = out.filter((n) => n.parentId === p.id)
      const have = new Set(sibs.map((s) => s.value.toLowerCase()))
      let pos = sibs.reduce((m, s) => Math.max(m, s.position + 1), 0)
      for (const v of values) if (!have.has(v.toLowerCase())) out.push({ id: newId(), parentId: p.id, depth: d, value: v, colorHex: null, pricePaise: null, isActive: true, position: pos++, sku: null, stock: d === depth ? 0 : null })
    }
    return out
  })

  function addLevel() {
    const d = depth + 1
    const values = parseList(newLevelValues)
    if (depth > 0 && nodes.length && !values.length) return
    setLevels([...levels, { name: DEFAULT_NAME[depth], kind: KIND_FOR_DEPTH[depth] }])
    if (depth > 0 && nodes.length) {
      setNodes((all) => {
        const leaves = all.filter((n) => n.depth === depth)
        const extra: TreeNode[] = []
        for (const leaf of leaves) values.forEach((v, i) => extra.push({ id: newId(), parentId: leaf.id, depth: d, value: v, colorHex: null, pricePaise: null, isActive: true, position: i, sku: null, stock: 0 }))
        return [...all.map((n) => (n.depth === depth ? { ...n, sku: null, stock: null } : n)), ...extra]
      })
    }
    setAddingLevel(false); setNewLevelValues('')
  }

  function removeLastLevel() {
    if (!depth) return
    setNodes((all) => all.filter((n) => n.depth < depth).map((n) => (n.depth === depth - 1 ? { ...n, sku: null, stock: 0 } : n)))
    setLevels(levels.slice(0, -1))
  }

  const priceHint = (id: string) => {
    const n = byId.get(id)
    if (!n) return ''
    const parentPrice = n.parentId ? effectivePrice(n.parentId, byId, basePricePaise) : { pricePaise: basePricePaise, fromLabel: null, from: 'product' }
    return `${formatINR(parentPrice.pricePaise, { decimals: false })} · ${n.parentId ? `from ${byId.get(n.parentId)?.value}` : 'base'}`
  }

  return (
    <div className="space-y-5">
      {/* Levels */}
      <div className="flex flex-wrap items-center gap-2">
        {levels.map((l, i) => (
          <div key={i} className="flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white py-1 pl-2.5 pr-1 shadow-xs">
            <span className="text-[11px] font-semibold text-zinc-400">{i + 1}</span>
            <input value={l.name} onChange={(e) => setLevels(levels.map((x, j) => (j === i ? { ...x, name: e.target.value.slice(0, 30) } : x)))} aria-label={`Level ${i + 1} name`}
              className="w-24 bg-transparent text-sm font-medium text-zinc-900 outline-none" />
            {i === depth - 1 && <button type="button" onClick={removeLastLevel} className="rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-rose-600" aria-label={`Remove level ${l.name}`}><X className="size-3.5" /></button>}
          </div>
        ))}
        {depth < 3 && !addingLevel && <Button size="sm" variant="ghost" icon={<Layers className="size-4" />} onClick={() => (depth === 0 || !nodes.length ? addLevel() : setAddingLevel(true))}>Add level ({DEFAULT_NAME[depth]})</Button>}
        {addingLevel && (
          <div className="flex flex-1 flex-wrap items-center gap-2 rounded-lg border border-indigo-200 bg-indigo-50/50 p-2">
            <input autoFocus value={newLevelValues} onChange={(e) => setNewLevelValues(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addLevel() } }}
              placeholder={`${DEFAULT_NAME[depth]} values, e.g. S, M, L, XL`} className="h-8 min-w-48 flex-1 rounded-md border border-zinc-200 bg-white px-2.5 text-sm outline-none focus:border-indigo-500" />
            <Button size="sm" onClick={addLevel} disabled={!parseList(newLevelValues).length}>Add to every item</Button>
            <Button size="sm" variant="ghost" onClick={() => setAddingLevel(false)}>Cancel</Button>
          </div>
        )}
      </div>

      {depth === 0 ? (
        <div className="rounded-xl border border-dashed border-zinc-200 p-5 text-sm text-zinc-500">
          This is a simple product with one price. Add a level for colours or sizes, each with its own price, SKU and stock.
          {productId ? (
            <div className="mt-4"><ColorGallery storeSlug={storeSlug} productId={productId} galleryId={productId} label="product" images={images.filter((i) => i.galleryId === productId)} onChange={(next) => setImages((all) => [...all.filter((i) => i.galleryId !== productId), ...next])} /></div>
          ) : <div className="mt-4">{pendingGallery('product', 'product')}</div>}
        </div>
      ) : (
        <>
          <AddValues label={levels[0].name} isColor={levels[0].kind === 'color'} onAdd={(vals, hex) => addValues(null, 1, vals, hex)} />
          {depth >= 2 && roots.length > 1 && <BulkAdd label={levels[1].name} parentLabel={levels[0].name} onAdd={(vals) => addEverywhere(2, vals)} />}
          {roots.length === 0 && <p className="rounded-xl bg-zinc-50 px-4 py-6 text-center text-sm text-zinc-500">Add the first {levels[0].name.toLowerCase()} above.</p>}
          <div className="space-y-4">
            {roots.map((root, ri) => {
              const kids = children.get(root.id) ?? []
              const saved = productId && savedNodeIds.has(root.id)
              return (
                <div key={root.id} className={cn('overflow-hidden rounded-xl border bg-white', root.isActive ? 'border-zinc-200' : 'border-dashed border-zinc-300 opacity-75')}>
                  <div className="flex flex-wrap items-center gap-3 border-b border-zinc-100 bg-zinc-50/60 px-4 py-3">
                    {levels[0].kind === 'color' && (
                      <label className="relative size-8 shrink-0 cursor-pointer rounded-full ring-2 ring-white shadow ring-offset-1 ring-offset-zinc-200" style={{ background: root.colorHex ?? '#ccc' }} title="Pick colour">
                        <input type="color" value={root.colorHex ?? '#cccccc'} onChange={(e) => update(root.id, { colorHex: e.target.value.toUpperCase() })} className="absolute inset-0 cursor-pointer opacity-0" aria-label={`Colour of ${root.value}`} />
                      </label>
                    )}
                    <input value={root.value} onChange={(e) => update(root.id, { value: e.target.value.slice(0, 40) })} aria-label={`${levels[0].name} name`}
                      className="h-9 min-w-0 flex-1 rounded-lg border border-transparent bg-transparent px-2 text-[15px] font-semibold text-zinc-900 outline-none hover:border-zinc-200 focus:border-indigo-500 focus:bg-white" />
                    <PriceInput value={root.pricePaise} onChange={(p) => update(root.id, { pricePaise: p })} placeholder={priceHint(root.id)} />
                    {depth === 1 && <LeafFields node={root} onChange={(patch) => update(root.id, patch)} skuPlaceholder={autoSku(productSku || 'SKU', [root.value])} />}
                    <div className="flex items-center gap-1">
                      <Switch size="sm" checked={root.isActive} onChange={(v) => update(root.id, { isActive: v })} />
                      <IconBtn label="Move up" disabled={ri === 0} onClick={() => move(root.id, -1)}><ArrowUp className="size-4" /></IconBtn>
                      <IconBtn label="Move down" disabled={ri === roots.length - 1} onClick={() => move(root.id, 1)}><ArrowDown className="size-4" /></IconBtn>
                      <IconBtn label={`Remove ${root.value}`} danger onClick={() => remove(root.id)}><Trash2 className="size-4" /></IconBtn>
                    </div>
                  </div>
                  <div className="px-4 py-4">
                    {saved ? (
                      <ColorGallery storeSlug={storeSlug} productId={productId!} galleryId={root.id} label={root.value}
                        images={images.filter((i) => i.galleryId === root.id)} onChange={(next) => setImages((all) => [...all.filter((i) => i.galleryId !== root.id), ...next])} />
                    ) : pendingGallery(root.id, root.value || 'this value')}
                  </div>
                  {depth >= 2 && (
                    <div className="border-t border-zinc-100">
                      <div className="hidden grid-cols-[1fr_150px_190px_96px_120px] gap-3 px-4 pt-3 text-[11px] font-semibold uppercase tracking-wide text-zinc-400 md:grid">
                        <span>{levels[1].name}</span><span>Price</span><span>SKU</span><span>Stock</span><span />
                      </div>
                      <ul className="divide-y divide-zinc-50 px-4 pb-2">
                        {kids.map((k, ki) => (
                          <ChildRow key={k.id} node={k} depth={depth} levels={levels} tree={children} productSku={productSku} byId={byId}
                            onUpdate={update} onRemove={remove} onMove={move} first={ki === 0} last={ki === kids.length - 1} priceHint={priceHint} onAdd={(vals) => addValues(k.id, 3, vals)} />
                        ))}
                      </ul>
                      <div className="px-4 pb-4"><AddValues compact label={levels[1].name} onAdd={(vals) => addValues(root.id, 2, vals)} /></div>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}

function ChildRow({ node, depth, levels, tree, productSku, byId, onUpdate, onRemove, onMove, first, last, priceHint, onAdd }: {
  node: TreeNode; depth: number; levels: Level[]; tree: Map<string | null, TreeNode[]>; productSku: string; byId: Map<string, TreeNode>
  onUpdate: (id: string, p: Partial<TreeNode>) => void; onRemove: (id: string) => void; onMove: (id: string, d: -1 | 1) => void
  first: boolean; last: boolean; priceHint: (id: string) => string; onAdd: (v: string[]) => void
}) {
  const isLeaf = node.depth === depth
  const path: string[] = []
  for (let c: TreeNode | undefined = node; c; c = c.parentId ? byId.get(c.parentId) : undefined) path.unshift(c.value)
  const kids = tree.get(node.id) ?? []
  return (
    <li className={cn('py-2', node.depth === 3 && 'ml-6 border-l border-zinc-100 pl-4')}>
      <div className="grid grid-cols-2 items-center gap-2 md:grid-cols-[1fr_150px_190px_96px_120px] md:gap-3">
        <input value={node.value} onChange={(e) => onUpdate(node.id, { value: e.target.value.slice(0, 40) })} aria-label={`${levels[node.depth - 1].name} value`}
          className={cn('col-span-2 h-9 rounded-lg border border-zinc-200 px-2.5 text-sm font-medium outline-none focus:border-indigo-500 md:col-span-1', !node.isActive && 'text-zinc-400 line-through')} />
        <PriceInput value={node.pricePaise} onChange={(p) => onUpdate(node.id, { pricePaise: p })} placeholder={priceHint(node.id)} />
        {isLeaf ? <LeafFields node={node} onChange={(p) => onUpdate(node.id, p)} skuPlaceholder={autoSku(productSku || 'SKU', path)} grid /> : <span className="col-span-2 text-xs text-zinc-500 md:col-span-2">{kids.length} {levels[node.depth]?.name.toLowerCase()} value(s) below</span>}
        <div className="col-span-2 flex items-center justify-end gap-1 md:col-span-1">
          <Switch size="sm" checked={node.isActive} onChange={(v) => onUpdate(node.id, { isActive: v })} />
          <IconBtn label="Move up" disabled={first} onClick={() => onMove(node.id, -1)}><ArrowUp className="size-3.5" /></IconBtn>
          <IconBtn label="Move down" disabled={last} onClick={() => onMove(node.id, 1)}><ArrowDown className="size-3.5" /></IconBtn>
          <IconBtn label={`Remove ${node.value}`} danger onClick={() => onRemove(node.id)}><Trash2 className="size-3.5" /></IconBtn>
        </div>
      </div>
      {node.depth === 2 && depth === 3 && (
        <ul className="mt-1">
          {kids.map((k, i) => <ChildRow key={k.id} node={k} depth={depth} levels={levels} tree={tree} productSku={productSku} byId={byId} onUpdate={onUpdate} onRemove={onRemove} onMove={onMove} first={i === 0} last={i === kids.length - 1} priceHint={priceHint} onAdd={() => undefined} />)}
          <li className="ml-6 pl-4 pt-1"><AddValues compact label={levels[2].name} onAdd={onAdd} /></li>
        </ul>
      )}
    </li>
  )
}

function LeafFields({ node, onChange, skuPlaceholder, grid }: { node: TreeNode; onChange: (p: Partial<TreeNode>) => void; skuPlaceholder: string; grid?: boolean }) {
  return (
    <>
      <input value={node.sku ?? ''} onChange={(e) => onChange({ sku: e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 48) || null })} placeholder={skuPlaceholder} aria-label="SKU"
        className={cn('h-9 rounded-lg border border-zinc-200 px-2.5 font-mono text-xs uppercase outline-none placeholder:text-zinc-400 focus:border-indigo-500', grid ? 'w-full' : 'w-44')} />
      <input type="number" inputMode="numeric" value={node.stock ?? 0} onChange={(e) => onChange({ stock: Math.max(-100000, Math.min(10_000_000, Math.trunc(Number(e.target.value) || 0))) })} aria-label="Stock"
        className={cn('h-9 rounded-lg border px-2.5 text-sm tabular-nums outline-none focus:border-indigo-500', (node.stock ?? 0) <= 0 ? 'border-amber-300 bg-amber-50/50' : 'border-zinc-200', grid ? 'w-full' : 'w-24')} />
    </>
  )
}

function PriceInput({ value, onChange, placeholder }: { value: number | null; onChange: (p: number | null) => void; placeholder: string }) {
  const [text, setText] = useState(paiseToInput(value))
  const [focus, setFocus] = useState(false)
  const shown = focus ? text : paiseToInput(value)
  return (
    <div className="relative w-full md:w-[150px]">
      <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-sm text-zinc-400">₹</span>
      <input value={shown} inputMode="decimal" aria-label="Price" placeholder={placeholder.replace(/^₹/, '')}
        onFocus={() => { setText(paiseToInput(value)); setFocus(true) }}
        onBlur={() => { setFocus(false); const p = text.trim() ? toPaise(text) : null; onChange(p) }}
        onChange={(e) => setText(e.target.value)}
        className={cn('h-9 w-full rounded-lg border pl-6 pr-2 text-sm tabular-nums outline-none placeholder:text-xs placeholder:text-zinc-400 focus:border-indigo-500', value != null ? 'border-indigo-200 bg-indigo-50/40 font-medium' : 'border-zinc-200')} />
    </div>
  )
}

function AddValues({ label, onAdd, isColor, compact }: { label: string; onAdd: (values: string[], hex?: string) => void; isColor?: boolean; compact?: boolean }) {
  const [text, setText] = useState('')
  const [hex, setHex] = useState('#2643A6')
  const add = () => { const v = parseList(text); if (v.length) { onAdd(v, isColor && v.length === 1 ? hex.toUpperCase() : undefined); setText('') } }
  return (
    <div className={cn('flex items-center gap-2', !compact && 'rounded-xl border border-zinc-200 bg-white p-2 shadow-xs')}>
      {isColor && <label className="relative size-8 shrink-0 cursor-pointer rounded-full shadow ring-2 ring-white ring-offset-1 ring-offset-zinc-200" style={{ background: hex }}><input type="color" value={hex} onChange={(e) => setHex(e.target.value)} className="absolute inset-0 cursor-pointer opacity-0" aria-label="New colour" /></label>}
      <input value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add() } }}
        placeholder={compact ? `Add ${label.toLowerCase()} (e.g. XXL)` : `Add ${label.toLowerCase()} — type a name, or several with commas`}
        className={cn('min-w-0 flex-1 rounded-lg px-2.5 text-sm outline-none', compact ? 'h-8 border border-dashed border-zinc-200 focus:border-indigo-500' : 'h-9')} />
      <Button size={compact ? 'xs' : 'sm'} variant={compact ? 'ghost' : 'secondary'} icon={<Plus className="size-4" />} onClick={add} disabled={!text.trim()}>Add</Button>
    </div>
  )
}

function BulkAdd({ label, parentLabel, onAdd }: { label: string; parentLabel: string; onAdd: (values: string[]) => void }) {
  const [text, setText] = useState('')
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl bg-zinc-50 px-3 py-2 text-sm">
      <span className="text-zinc-600">Add {label.toLowerCase()} to every {parentLabel.toLowerCase()}:</span>
      <input value={text} onChange={(e) => setText(e.target.value)} placeholder="S, M, L" className="h-8 w-40 rounded-md border border-zinc-200 bg-white px-2.5 outline-none focus:border-indigo-500"
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onAdd(parseList(text)); setText('') } }} />
      <Button size="xs" variant="outline" disabled={!text.trim()} onClick={() => { onAdd(parseList(text)); setText('') }}>Add to all</Button>
    </div>
  )
}

function IconBtn({ label, onClick, disabled, danger, children }: { label: string; onClick: () => void; disabled?: boolean; danger?: boolean; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} disabled={disabled}
      className={cn('grid size-8 place-items-center rounded-lg text-zinc-400 transition hover:bg-zinc-100 disabled:opacity-30', danger ? 'hover:text-rose-600' : 'hover:text-zinc-700')}>
      {children}
    </button>
  )
}
