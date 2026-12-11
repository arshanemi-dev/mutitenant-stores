import { cn } from '@/lib/shared/cn'

const MAP: Record<string, [string, string]> = {
  pending: ['Open order', 'bg-amber-500/15 text-amber-700'], placed: ['Order placed', 'bg-sky-500/10 text-sky-700'], confirmed: ['Confirmed', 'bg-indigo-500/10 text-indigo-700'], packed: ['Packed', 'bg-violet-500/10 text-violet-700'],
  dispatched: ['Dispatched', 'bg-amber-500/10 text-amber-700'], delivered: ['Delivered', 'bg-emerald-500/10 text-emerald-700'], cancelled: ['Cancelled', 'bg-zinc-500/10 text-zinc-600'],
  returned: ['Returned', 'bg-rose-500/10 text-rose-700'], unpaid: ['Payment due', 'bg-rose-500/10 text-rose-700'], partly_paid: ['Part paid', 'bg-amber-500/10 text-amber-700'], paid: ['Paid', 'bg-emerald-500/10 text-emerald-700'],
}
export function StoreStatus({ status }: { status: string }) {
  const [label, cls] = MAP[status] ?? [status, 'bg-zinc-500/10 text-zinc-600']
  return <span className={cn('inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold', cls)}>{label}</span>
}
