import { cn } from '@/lib/shared/cn'

/** Usage bar: turns amber at 80% and red at 95%. */
export function Meter({ value, max, label, detail, className }: { value: number; max: number; label?: React.ReactNode; detail?: React.ReactNode; className?: string }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0
  const tone = pct >= 95 ? 'bg-rose-500' : pct >= 80 ? 'bg-amber-500' : 'bg-indigo-500'
  return (
    <div className={className}>
      {(label || detail) && <div className="mb-1.5 flex items-baseline justify-between gap-2 text-[13px]"><span className="font-medium text-zinc-700">{label}</span><span className="tabular-nums text-zinc-500">{detail}</span></div>}
      <div className="h-2 overflow-hidden rounded-full bg-zinc-100" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
        <div className={cn('h-full rounded-full transition-all', tone)} style={{ width: `${Math.max(pct, value > 0 ? 2 : 0)}%` }} />
      </div>
    </div>
  )
}

export const formatBytes = (b: number) => (b >= 1024 ** 3 ? `${(b / 1024 ** 3).toFixed(2)} GB` : b >= 1024 ** 2 ? `${(b / 1024 ** 2).toFixed(1)} MB` : `${Math.round(b / 1024)} KB`)
