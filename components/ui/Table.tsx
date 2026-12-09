import Link from 'next/link'
import { cn } from '@/lib/shared/cn'

export function Table({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cn('overflow-x-auto scrollbar-thin', className)}>
      <table className="w-full min-w-[640px] border-collapse text-sm">{children}</table>
    </div>
  )
}
export const Th = ({ children, className, align }: { children?: React.ReactNode; className?: string; align?: 'right' | 'center' }) => (
  <th className={cn('border-b border-zinc-100 bg-zinc-50/60 px-4 py-2.5 text-left text-xs font-medium uppercase tracking-wide text-zinc-500 first:pl-5 last:pr-5', align === 'right' && 'text-right', align === 'center' && 'text-center', className)}>{children}</th>
)
export const Td = ({ children, className, align }: { children?: React.ReactNode; className?: string; align?: 'right' | 'center' }) => (
  <td className={cn('border-b border-zinc-100 px-4 py-3 align-middle text-zinc-700 first:pl-5 last:pr-5', align === 'right' && 'text-right tabular-nums', align === 'center' && 'text-center', className)}>{children}</td>
)
export const Tr = ({ children, className }: { children: React.ReactNode; className?: string }) => (
  <tr className={cn('transition-colors hover:bg-zinc-50/70 [&:last-child>td]:border-0', className)}>{children}</tr>
)

/** Server-side paging: keeps the other search params. */
export function Pagination({ page, pageSize, total, basePath, params }: { page: number; pageSize: number; total: number; basePath: string; params: Record<string, string | undefined> }) {
  const pages = Math.max(1, Math.ceil(total / pageSize))
  const href = (p: number) => {
    const sp = new URLSearchParams(Object.entries(params).filter(([, v]) => v) as [string, string][])
    if (p > 1) sp.set('page', String(p)); else sp.delete('page')
    const s = sp.toString()
    return s ? `${basePath}?${s}` : basePath
  }
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1
  const to = Math.min(total, page * pageSize)
  const link = 'inline-flex h-8 items-center rounded-lg border border-zinc-200 bg-white px-3 text-[13px] font-medium text-zinc-700 hover:bg-zinc-50'
  return (
    <div className="flex items-center justify-between gap-3 border-t border-zinc-100 px-5 py-3 text-[13px] text-zinc-500">
      <span className="tabular-nums">{from}–{to} of {total}</span>
      <div className="flex gap-2">
        {page > 1 ? <Link className={link} href={href(page - 1)}>Previous</Link> : <span className={cn(link, 'pointer-events-none opacity-40')}>Previous</span>}
        {page < pages ? <Link className={link} href={href(page + 1)}>Next</Link> : <span className={cn(link, 'pointer-events-none opacity-40')}>Next</span>}
      </div>
    </div>
  )
}
