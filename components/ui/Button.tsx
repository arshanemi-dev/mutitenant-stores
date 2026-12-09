import Link from 'next/link'
import { cn } from '@/lib/shared/cn'
import { Spinner } from './Spinner'

type Variant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger' | 'success'
type Size = 'xs' | 'sm' | 'md' | 'lg'

const VARIANTS: Record<Variant, string> = {
  primary: 'bg-indigo-600 text-white shadow-sm shadow-indigo-600/20 hover:bg-indigo-500 active:bg-indigo-700 disabled:bg-indigo-300',
  secondary: 'bg-zinc-900 text-white shadow-sm hover:bg-zinc-800 active:bg-black disabled:bg-zinc-300',
  outline: 'border border-zinc-200 bg-white text-zinc-800 shadow-xs hover:bg-zinc-50 hover:border-zinc-300 active:bg-zinc-100 disabled:text-zinc-400',
  ghost: 'text-zinc-700 hover:bg-zinc-100 active:bg-zinc-200 disabled:text-zinc-400',
  danger: 'bg-rose-600 text-white shadow-sm hover:bg-rose-500 active:bg-rose-700 disabled:bg-rose-300',
  success: 'bg-emerald-600 text-white shadow-sm hover:bg-emerald-500 active:bg-emerald-700 disabled:bg-emerald-300',
}
const SIZES: Record<Size, string> = {
  xs: 'h-7 gap-1 rounded-md px-2 text-xs',
  sm: 'h-8 gap-1.5 rounded-lg px-3 text-[13px]',
  md: 'h-10 gap-2 rounded-lg px-4 text-sm',
  lg: 'h-12 gap-2 rounded-xl px-5 text-[15px]',
}

export type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant; size?: Size; loading?: boolean; icon?: React.ReactNode; href?: string; full?: boolean
}

export function buttonClass(variant: Variant = 'primary', size: Size = 'md', full = false, extra?: string) {
  return cn(
    'inline-flex shrink-0 select-none items-center justify-center whitespace-nowrap font-medium transition-colors disabled:cursor-not-allowed',
    VARIANTS[variant], SIZES[size], full && 'w-full', extra,
  )
}

export function Button({ variant = 'primary', size = 'md', loading, icon, href, full, className, children, disabled, ...rest }: ButtonProps) {
  const cls = buttonClass(variant, size, full, className)
  const inner = (
    <>
      {loading ? <Spinner className="size-4" /> : icon}
      {children}
    </>
  )
  if (href) return <Link href={href} className={cls}>{inner}</Link>
  return (
    <button type="button" className={cls} disabled={disabled || loading} aria-busy={loading || undefined} {...rest}>
      {inner}
    </button>
  )
}
