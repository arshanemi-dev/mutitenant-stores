'use client'

import { CheckCircle2 } from 'lucide-react'
import { Input } from '@/components/ui/Field'
import { checkGstin, stateName } from '@/lib/shared/gstin'

/** GSTIN with a live checksum check. Calls onState with the state code from the first two digits. */
export function GstinInput({ value, onChange, error, label = 'GSTIN', hint = 'Optional. We check the number as you type.', onState }: {
  value: string; onChange: (v: string) => void; error?: string; label?: string; hint?: string; onState?: (code: string) => void
}) {
  const v = value.trim().toUpperCase()
  const check = v.length === 15 ? checkGstin(v) : null
  return (
    <Input
      label={label} value={value} maxLength={15} autoCapitalize="characters" spellCheck={false} className="font-mono uppercase tracking-wide"
      onChange={(e) => {
        const next = e.target.value.toUpperCase().replace(/[^0-9A-Z]/g, '')
        onChange(next)
        const c = next.length === 15 ? checkGstin(next) : null
        if (c?.ok) onState?.(c.stateCode)
      }}
      error={error ?? (check && !check.ok ? check.error : undefined)}
      hint={check?.ok ? <span className="inline-flex items-center gap-1 font-medium text-emerald-600"><CheckCircle2 className="size-3.5" /> Valid · {stateName(check.stateCode)}</span> : hint}
      placeholder="24ABCDE1234F1Z5"
    />
  )
}
