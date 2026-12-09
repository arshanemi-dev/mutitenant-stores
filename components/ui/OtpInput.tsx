'use client'

import { useRef } from 'react'
import { cn } from '@/lib/shared/cn'

// Six boxes; typing moves forward, Backspace moves back, paste fills all. Works with SMS autofill.
export function OtpInput({ value, onChange, onComplete, disabled, error, autoFocus = true, className }: {
  value: string; onChange: (v: string) => void; onComplete?: (v: string) => void; disabled?: boolean; error?: boolean; autoFocus?: boolean; className?: string
}) {
  const refs = useRef<Array<HTMLInputElement | null>>([])
  const digits = Array.from({ length: 6 }, (_, i) => value[i] ?? '')
  const set = (v: string) => {
    const clean = v.replace(/\D/g, '').slice(0, 6)
    onChange(clean)
    if (clean.length === 6) onComplete?.(clean)
    return clean
  }
  return (
    <div className={cn('flex justify-between gap-2', className)} role="group" aria-label="6-digit code">
      {digits.map((d, i) => (
        <input
          key={i} ref={(el) => { refs.current[i] = el }} value={d} disabled={disabled} inputMode="numeric" maxLength={6}
          autoComplete={i === 0 ? 'one-time-code' : 'off'} autoFocus={autoFocus && i === 0} aria-label={`Digit ${i + 1}`}
          className={cn('h-12 w-full min-w-0 rounded-xl border bg-white text-center text-lg font-semibold tabular-nums text-zinc-900 shadow-xs outline-none transition sm:h-14 sm:text-xl',
            'focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/15', error ? 'border-rose-400' : 'border-zinc-200')}
          onChange={(e) => {
            const raw = e.target.value.replace(/\D/g, '')
            if (raw.length > 1) { const v = set(raw); refs.current[Math.min(v.length, 5)]?.focus(); return }
            const next = (value.slice(0, i) + raw + value.slice(i + 1)).slice(0, 6)
            set(next)
            if (raw && i < 5) refs.current[i + 1]?.focus()
          }}
          onKeyDown={(e) => {
            if (e.key === 'Backspace' && !d && i > 0) { refs.current[i - 1]?.focus(); set(value.slice(0, i - 1) + value.slice(i)) }
            if (e.key === 'ArrowLeft' && i > 0) refs.current[i - 1]?.focus()
            if (e.key === 'ArrowRight' && i < 5) refs.current[i + 1]?.focus()
          }}
          onPaste={(e) => { e.preventDefault(); const v = set(e.clipboardData.getData('text')); refs.current[Math.min(v.length, 5)]?.focus() }}
        />
      ))}
    </div>
  )
}

