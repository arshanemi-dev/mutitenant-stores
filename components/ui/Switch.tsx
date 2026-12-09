'use client'

import { cn } from '@/lib/shared/cn'

export function Switch({ checked, onChange, disabled, label, description, size = 'md' }: {
  checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; label?: React.ReactNode; description?: React.ReactNode; size?: 'sm' | 'md'
}) {
  const btn = (
    <button
      type="button" role="switch" aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)}
      className={cn('relative inline-flex shrink-0 items-center rounded-full transition-colors disabled:opacity-50',
        size === 'sm' ? 'h-5 w-9' : 'h-6 w-11', checked ? 'bg-indigo-600' : 'bg-zinc-200')}
    >
      <span className={cn('inline-block rounded-full bg-white shadow-sm ring-1 ring-black/5 transition-transform',
        size === 'sm' ? 'size-4' : 'size-5', checked ? (size === 'sm' ? 'translate-x-[18px]' : 'translate-x-[22px]') : 'translate-x-0.5')} />
    </button>
  )
  if (!label) return btn
  return (
    <label className="flex cursor-pointer items-start justify-between gap-4">
      <span>
        <span className="block text-sm font-medium text-zinc-800">{label}</span>
        {description && <span className="mt-0.5 block text-[13px] text-zinc-500">{description}</span>}
      </span>
      {btn}
    </label>
  )
}
