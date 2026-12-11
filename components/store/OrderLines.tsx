import Link from 'next/link'
import { ImageOff } from 'lucide-react'
import { formatINR } from '@/lib/shared/money'

export type ShownLine = { id: string; title: string; variant: string | null; sku: string; image: string | null; slug?: string | null; qty: number; unit: string
  unitPricePaise: number; listPricePaise: number | null; discountPct: number; discountPaise: number; totalPaise: number }
export type ShownTotals = { itemsTotalPaise: number; discountPaise: number; subtotalPaise: number; cgstPaise: number; sgstPaise: number; igstPaise: number; roundOffPaise: number; totalPaise: number; gstCharged: boolean; priceMode: string }

export const shownLine = (i: any): ShownLine => ({
  id: i.id, title: i.title, variant: i.variant_label, sku: i.sku, image: i.image_url, slug: i.slug, qty: i.qty, unit: i.unit,
  unitPricePaise: Number(i.unit_price_paise), listPricePaise: i.list_price_paise == null ? null : Number(i.list_price_paise),
  discountPct: Number(i.discount_pct ?? 0), discountPaise: Number(i.discount_paise ?? 0), totalPaise: Number(i.total_paise),
})
export const shownTotals = (o: any): ShownTotals => ({
  itemsTotalPaise: Number(o.items_total_paise), discountPaise: Number(o.discount_paise), subtotalPaise: Number(o.subtotal_paise),
  cgstPaise: Number(o.cgst_paise), sgstPaise: Number(o.sgst_paise), igstPaise: Number(o.igst_paise), roundOffPaise: Number(o.round_off_paise),
  totalPaise: Number(o.total_paise), gstCharged: !!o.seller_snapshot?.gstCharged, priceMode: o.price_mode,
})

export function LineThumb({ src, alt, href }: { src: string | null; alt: string; href?: string | null }) {
  const img = src ? <img src={src} alt={alt} className="size-full object-cover" loading="lazy" /> : <span className="grid size-full place-items-center text-st-muted"><ImageOff className="size-5" /></span>
  const cls = 'size-20 shrink-0 overflow-hidden rounded-st bg-st-surface ring-1 ring-st-border sm:size-24'
  return href ? <Link href={href} className={cls}>{img}</Link> : <span className={cls}>{img}</span>
}

/** Read-only lines with photos, rate, discount and amount — the quotation and placed-order views. */
export function OrderLines({ lines }: { lines: ShownLine[] }) {
  return (
    <ul className="divide-y divide-st-border">
      {lines.map((l) => (
        <li key={l.id} className="flex gap-4 p-4">
          <LineThumb src={l.image} alt={l.title} />
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-medium leading-snug">{l.title}</p>
                {l.variant && <p className="mt-0.5 text-sm text-st-muted">{l.variant}</p>}
                <p className="mt-0.5 font-mono text-[11px] text-st-muted">{l.sku}</p>
              </div>
              <p className="shrink-0 text-right font-bold tabular-nums">{formatINR(l.totalPaise)}</p>
            </div>
            <PriceLine l={l} />
          </div>
        </li>
      ))}
    </ul>
  )
}

export function PriceLine({ l }: { l: ShownLine }) {
  const special = l.listPricePaise != null && l.listPricePaise !== l.unitPricePaise
  return (
    <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm tabular-nums">
      <span className="text-st-muted">{l.qty} {l.unit} ×</span>
      {special && <span className="text-st-muted line-through">{formatINR(l.listPricePaise!)}</span>}
      <span className="font-medium">{formatINR(l.unitPricePaise)}</span>
      {l.discountPct > 0 && <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-xs font-semibold text-emerald-700">{l.discountPct}% off</span>}
      {special && <span className="rounded-full bg-st-accent/15 px-2 py-0.5 text-xs font-semibold text-st-text">Special price</span>}
    </p>
  )
}

export function Totals({ t, estimate }: { t: ShownTotals; estimate?: string }) {
  const row = (k: string, v: number, cls = '') => <div className={`flex justify-between text-sm ${cls}`}><span className="text-st-muted">{k}</span><span className="tabular-nums">{formatINR(v)}</span></div>
  return (
    <div className="space-y-2">
      {t.discountPaise > 0 && <>{row('Items total', t.itemsTotalPaise)}<div className="flex justify-between text-sm font-medium text-emerald-700"><span>Discount</span><span className="tabular-nums">−{formatINR(t.discountPaise)}</span></div></>}
      {row(t.priceMode === 'inclusive' ? 'Value before GST' : 'Taxable value', t.subtotalPaise)}
      {t.gstCharged && (t.igstPaise > 0 ? row('IGST', t.igstPaise) : <>{row('CGST', t.cgstPaise)}{row('SGST', t.sgstPaise)}</>)}
      {t.roundOffPaise !== 0 && row('Round off', t.roundOffPaise)}
      <div className="flex justify-between border-t border-st-border pt-3 text-lg font-bold"><span>Total</span><span className="tabular-nums">{formatINR(t.totalPaise)}</span></div>
      {estimate && <p className="text-xs text-st-muted">{estimate}</p>}
    </div>
  )
}
