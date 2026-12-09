import { formatINR } from '@/lib/shared/money'
import type { Priced } from './usePricedCart'

export function Summary({ data, note }: { data: Priced; note?: string }) {
  const t = data.totals
  const row = (k: string, v: number, strong = false) => (
    <div className={strong ? 'flex justify-between border-t border-st-border pt-3 text-lg font-bold' : 'flex justify-between text-sm text-st-muted'}>
      <span>{k}</span><span className="tabular-nums text-st-text">{formatINR(v)}</span>
    </div>
  )
  return (
    <div className="space-y-2.5">
      {row(data.priceMode === 'inclusive' ? 'Value before GST' : 'Subtotal', t.subtotalPaise)}
      {data.gstCharged && (t.intraState ? <>{row('CGST', t.cgstPaise)}{row('SGST', t.sgstPaise)}</> : row('IGST', t.igstPaise))}
      {t.roundOffPaise !== 0 && row('Round off', t.roundOffPaise)}
      {row('Total', t.totalPaise, true)}
      {note && <p className="text-xs text-st-muted">{note}</p>}
    </div>
  )
}
