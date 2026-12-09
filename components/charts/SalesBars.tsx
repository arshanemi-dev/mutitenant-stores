'use client'

import { useState } from 'react'
import { formatINR } from '@/lib/shared/money'

// 30-day sales, one series (indigo-500 passed the palette check: lightness, chroma, 3:1 contrast).
// Thin bars with 4px rounded tops on the baseline, 2px gaps, a recessive grid, and a hover tooltip
// per bar. A hidden table carries the same numbers for screen readers.
type Point = { day: string; paise: number; orders: number }

const fmtDay = (d: string) => new Date(`${d}T00:00:00+05:30`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })
const short = (p: number) => {
  const r = p / 100
  if (r >= 1e7) return `₹${(r / 1e7).toFixed(1)}Cr`
  if (r >= 1e5) return `₹${(r / 1e5).toFixed(1)}L`
  if (r >= 1e3) return `₹${(r / 1e3).toFixed(r >= 1e4 ? 0 : 1)}k`
  return `₹${Math.round(r)}`
}

export function SalesBars({ data }: { data: Point[] }) {
  const [hover, setHover] = useState<number | null>(null)
  const W = 720, H = 220, L = 44, R = 8, T = 12, B = 26
  const max = Math.max(...data.map((d) => d.paise), 1)
  const step = niceStep(max / 4)
  const top = Math.ceil(max / step) * step
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step)
  const pw = W - L - R, ph = H - T - B
  const slot = pw / data.length
  const bw = Math.max(2, slot - 2)
  const y = (v: number) => T + ph - (v / top) * ph
  const h = hover !== null ? data[hover] : null
  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="Daily sales for the last 30 days" onMouseLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke={t === 0 ? '#d4d4d8' : '#f4f4f5'} strokeWidth={1} />
            <text x={L - 8} y={y(t) + 4} textAnchor="end" className="fill-zinc-500 text-[11px] tabular-nums">{short(t)}</text>
          </g>
        ))}
        {data.map((d, i) => {
          const x = L + i * slot + 1
          const bh = Math.max(0, y(0) - y(d.paise))
          const r = Math.min(4, bw / 2, bh)
          return (
            <g key={d.day} onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} tabIndex={0} aria-label={`${fmtDay(d.day)}: ${formatINR(d.paise)}, ${d.orders} orders`}>
              <rect x={L + i * slot} y={T} width={slot} height={ph} fill="transparent" />
              {bh > 0 && (
                <path d={`M${x},${y(0)} V${y(0) - bh + r} Q${x},${y(0) - bh} ${x + r},${y(0) - bh} H${x + bw - r} Q${x + bw},${y(0) - bh} ${x + bw},${y(0) - bh + r} V${y(0)} Z`}
                  fill={hover === i ? '#4f46e5' : '#6366f1'} className="transition-colors" />
              )}
              {(i % 5 === 4 || i === data.length - 1) && <text x={x + bw / 2} y={H - 8} textAnchor="middle" className="fill-zinc-500 text-[11px]">{fmtDay(d.day)}</text>}
            </g>
          )
        })}
        {hover !== null && <line x1={L + hover * slot + slot / 2} x2={L + hover * slot + slot / 2} y1={T} y2={y(0)} stroke="#a1a1aa" strokeDasharray="3 3" strokeWidth={1} pointerEvents="none" />}
      </svg>
      {h && (
        <div className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs shadow-lg"
          style={{ left: `${((L + (hover! + 0.5) * slot) / W) * 100}%` }}>
          <p className="font-medium text-zinc-500">{fmtDay(h.day)}</p>
          <p className="mt-0.5 text-sm font-semibold tabular-nums text-zinc-900">{formatINR(h.paise)}</p>
          <p className="text-zinc-500">{h.orders} order{h.orders === 1 ? '' : 's'}</p>
        </div>
      )}
      <table className="sr-only">
        <caption>Daily sales, last 30 days</caption>
        <thead><tr><th>Day</th><th>Sales</th><th>Orders</th></tr></thead>
        <tbody>{data.map((d) => <tr key={d.day}><td>{fmtDay(d.day)}</td><td>{formatINR(d.paise)}</td><td>{d.orders}</td></tr>)}</tbody>
      </table>
    </div>
  )
}

function niceStep(raw: number) {
  if (raw <= 0) return 100
  const p = Math.pow(10, Math.floor(Math.log10(raw)))
  const n = raw / p
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p
}
