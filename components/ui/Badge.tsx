import { cn } from '@/lib/shared/cn'

export type Tone = 'gray' | 'green' | 'amber' | 'red' | 'blue' | 'indigo' | 'violet'
const TONES: Record<Tone, string> = {
  gray: 'bg-zinc-100 text-zinc-700 ring-zinc-200',
  green: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  amber: 'bg-amber-50 text-amber-800 ring-amber-200',
  red: 'bg-rose-50 text-rose-700 ring-rose-200',
  blue: 'bg-sky-50 text-sky-700 ring-sky-200',
  indigo: 'bg-indigo-50 text-indigo-700 ring-indigo-200',
  violet: 'bg-violet-50 text-violet-700 ring-violet-200',
}

export function Badge({ tone = 'gray', dot, className, children }: { tone?: Tone; dot?: boolean; className?: string; children: React.ReactNode }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset', TONES[tone], className)}>
      {dot && <span className="size-1.5 rounded-full bg-current opacity-80" />}
      {children}
    </span>
  )
}

const STATUS: Record<string, [Tone, string]> = {
  active: ['green', 'Active'], draft: ['gray', 'Draft'], archived: ['gray', 'Archived'], invited: ['amber', 'Invite sent'], paused: ['red', 'Paused'],
  grace: ['amber', 'Grace period'], suspended: ['red', 'Suspended'], closed: ['gray', 'Closed'], scheduled: ['blue', 'Scheduled'], expired: ['gray', 'Expired'],
  cancelled: ['gray', 'Cancelled'], pending: ['amber', 'Open order'], placed: ['blue', 'Placed'], confirmed: ['indigo', 'Confirmed'], packed: ['violet', 'Packed'], dispatched: ['amber', 'Dispatched'],
  delivered: ['green', 'Delivered'], returned: ['red', 'Returned'], unpaid: ['red', 'Unpaid'], partly_paid: ['amber', 'Part paid'], paid: ['green', 'Paid'],
  blocked: ['red', 'Blocked'], recorded: ['green', 'Recorded'], void: ['gray', 'Void'], open: ['amber', 'Open'], done: ['green', 'Done'], rejected: ['gray', 'Rejected'],
}

export function StatusBadge({ status, className }: { status: string; className?: string }) {
  const [tone, label] = STATUS[status] ?? ['gray', status]
  return <Badge tone={tone} dot className={className}>{label}</Badge>
}
