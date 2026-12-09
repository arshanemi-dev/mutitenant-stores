// Payment allocation and ageing (plans/11-accounts-and-dues.md).

export type OpenBill = { orderId: string; placedAt: Date; openPaise: number }
export type Allocation = { orderId: string; amountPaise: number }

/** Oldest bills first. Whatever is left over stays as advance. */
export function allocateOldestFirst(amountPaise: number, bills: OpenBill[]): { allocations: Allocation[]; advancePaise: number } {
  let left = amountPaise
  const allocations: Allocation[] = []
  for (const b of [...bills].sort((a, b) => a.placedAt.getTime() - b.placedAt.getTime())) {
    if (left <= 0) break
    if (b.openPaise <= 0) continue
    const take = Math.min(left, b.openPaise)
    allocations.push({ orderId: b.orderId, amountPaise: take })
    left -= take
  }
  return { allocations, advancePaise: left }
}

export type PaymentStatus = 'unpaid' | 'partly_paid' | 'paid'
export function paymentStatusFor(totalPaise: number, allocatedPaise: number): PaymentStatus {
  if (allocatedPaise >= totalPaise) return 'paid'
  return allocatedPaise > 0 ? 'partly_paid' : 'unpaid'
}

export type AgeBucket = '0-30' | '31-60' | '61-90' | '90+'
export function ageBucket(placedAt: Date, now: Date = new Date()): AgeBucket {
  const days = Math.floor((now.getTime() - placedAt.getTime()) / 86400000)
  if (days <= 30) return '0-30'
  if (days <= 60) return '31-60'
  if (days <= 90) return '61-90'
  return '90+'
}
