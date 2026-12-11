'use client'

import { Minus, Plus } from 'lucide-react'
import { cn } from '@/lib/shared/cn'

export function Stepper({ value, min, max, onChange, size = 'md' }: { value: number; min: number; max: number; onChange: (v: number) => void; size?: 'sm' | 'md' }) {
  const h = size === 'sm' ? 'h-9' : 'h-11'
  return (
    <div className={cn('inline-flex items-center rounded-st border border-st-border bg-st-card', h)}>
      <button type="button" onClick={() => onChange(Math.max(min, value - 1))} disabled={value <= min} className={cn('grid place-items-center text-st-muted hover:text-st-text disabled:opacity-30', size === 'sm' ? 'w-8' : 'w-11')} aria-label="Less"><Minus className="size-4" /></button>
      <input value={value} inputMode="numeric" aria-label="Quantity" onChange={(e) => { const n = Math.trunc(Number(e.target.value.replace(/\D/g, '')) || min); onChange(Math.max(min, Math.min(Math.max(min, max), n))) }}
        className={cn('w-12 bg-transparent text-center font-semibold tabular-nums outline-none', size === 'sm' && 'w-10 text-sm')} />
      <button type="button" onClick={() => onChange(Math.min(Math.max(min, max), value + 1))} disabled={value >= max} className={cn('grid place-items-center text-st-muted hover:text-st-text disabled:opacity-30', size === 'sm' ? 'w-8' : 'w-11')} aria-label="More"><Plus className="size-4" /></button>
    </div>
  )
}
