// Variation tree helpers (Product → Color → Size …). A node's price is NULL when it takes
// the price from the level above (plans/08-product-catalog.md#3-price-at-every-level).

export type TreeNode = {
  id: string
  parentId: string | null
  depth: number // 1 = first level (usually Color)
  value: string
  colorHex?: string | null
  pricePaise: number | null
  sku?: string | null
  stock?: number | null
  isActive: boolean
  position: number
}

export type PriceSource = { pricePaise: number; from: 'self' | 'parent' | 'product'; fromLabel: string | null }

export function indexNodes(nodes: TreeNode[]) {
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const children = new Map<string | null, TreeNode[]>()
  for (const n of nodes) {
    const list = children.get(n.parentId) ?? []
    list.push(n)
    children.set(n.parentId, list)
  }
  for (const list of children.values()) list.sort((a, b) => a.position - b.position)
  return { byId, children }
}

/** effectivePrice(node) = node.price ?? effectivePrice(parent) ?? base price */
export function effectivePrice(nodeId: string, byId: Map<string, TreeNode>, basePricePaise: number): PriceSource {
  const start = byId.get(nodeId)
  if (start?.pricePaise != null) return { pricePaise: start.pricePaise, from: 'self', fromLabel: null }
  let cur = start?.parentId ? byId.get(start.parentId) : undefined
  while (cur) {
    if (cur.pricePaise != null) return { pricePaise: cur.pricePaise, from: 'parent', fromLabel: cur.value }
    cur = cur.parentId ? byId.get(cur.parentId) : undefined
  }
  return { pricePaise: basePricePaise, from: 'product', fromLabel: null }
}

/** Sellable items = nodes with no children. */
export function leafNodes(nodes: TreeNode[]): TreeNode[] {
  const parents = new Set(nodes.map((n) => n.parentId).filter(Boolean))
  return nodes.filter((n) => !parents.has(n.id))
}

/** Values from level 1 down to this node, e.g. ['Red', 'XL']. */
export function nodePath(nodeId: string, byId: Map<string, TreeNode>): TreeNode[] {
  const out: TreeNode[] = []
  let cur = byId.get(nodeId)
  while (cur) {
    out.unshift(cur)
    cur = cur.parentId ? byId.get(cur.parentId) : undefined
  }
  return out
}

/** Min/max price over active sellable items (or the base price for a simple product). */
export function priceRange(nodes: TreeNode[], basePricePaise: number): [number, number] {
  if (nodes.length === 0) return [basePricePaise, basePricePaise]
  const { byId } = indexNodes(nodes)
  const active = leafNodes(nodes).filter((n) => isActivePath(n.id, byId))
  if (active.length === 0) return [basePricePaise, basePricePaise]
  const prices = active.map((n) => effectivePrice(n.id, byId, basePricePaise).pricePaise)
  return [Math.min(...prices), Math.max(...prices)]
}

export function isActivePath(nodeId: string, byId: Map<string, TreeNode>): boolean {
  return nodePath(nodeId, byId).every((n) => n.isActive)
}

/** "KRT-101" + ['Red', 'XL'] → "KRT-101-RED-XL" */
export function autoSku(productSku: string, values: string[]): string {
  const part = (v: string) => v.replace(/[^a-z0-9]/gi, '').slice(0, 3).toUpperCase() || 'X'
  return [productSku.toUpperCase(), ...values.map(part)].join('-').slice(0, 48)
}
