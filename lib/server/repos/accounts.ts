import 'server-only'
import type { z } from 'zod'
import { ApiError } from '../api'
import type { Db, Queryable } from '../db'
import { audit } from '../security/limits'
import { allocateOldestFirst, ageBucket, paymentStatusFor, type AgeBucket } from '@/lib/shared/allocation'
import type { paymentSchema } from '@/lib/shared/schemas'

// Accounts and dues (plans/11-accounts-and-dues.md). The ledger is append-only:
// + amount = the customer owes more (bill), − amount = money in or a credit note.

type PaymentInput = z.infer<typeof paymentSchema>

async function openBills(q: Queryable, storeId: string, customerId: string) {
  const rows = await q.query<{ id: string; order_no: string; placed_at: Date; total_paise: number; paid: number }>(
    `select o.id, o.order_no, o.placed_at, o.total_paise,
       coalesce((select sum(amount_paise) from payment_allocations a where a.order_id = o.id), 0)::bigint as paid
     from orders o where o.store_id = $1 and o.customer_id = $2 and o.status not in ('pending', 'cancelled', 'returned')
       and exists (select 1 from invoices iv where iv.order_id = o.id)
     order by o.placed_at`, [storeId, customerId])
  return rows.map((r) => ({ orderId: r.id, orderNo: r.order_no, placedAt: new Date(r.placed_at), totalPaise: Number(r.total_paise), openPaise: Number(r.total_paise) - Number(r.paid) }))
    .filter((r) => r.openPaise > 0)
}

async function refreshPaymentStatus(q: Queryable, storeId: string, orderIds: string[]) {
  if (!orderIds.length) return
  await q.query(
    `update orders o set payment_status = case
       when paid.amount >= o.total_paise then 'paid' when paid.amount > 0 then 'partly_paid' else 'unpaid' end
     from (select o2.id, coalesce((select sum(amount_paise) from payment_allocations a where a.order_id = o2.id), 0) as amount
           from orders o2 where o2.store_id = $1 and o2.id = any($2::uuid[])) paid
     where o.id = paid.id`, [storeId, `{${orderIds.join(',')}}`])
}

export async function recordPayment(db: Db, storeId: string, input: PaymentInput, actorId: string) {
  return db.tx(async (q) => {
    // One payment at a time per customer, so two people can't allocate the same bill twice.
    const [c] = await q.query<{ id: string }>('select id from customers where store_id = $1 and id = $2 for update', [storeId, input.customerId])
    if (!c) throw new ApiError(404, 'Customer not found')
    const open = await openBills(q, storeId, input.customerId)
    let allocations: Array<{ orderId: string; amountPaise: number }>
    if (input.allocations?.length) {
      const byId = new Map(open.map((b) => [b.orderId, b]))
      let sum = 0
      for (const a of input.allocations) {
        const bill = byId.get(a.orderId)
        if (!bill) throw new ApiError(400, 'One of the chosen bills is already paid or not found')
        if (a.amountPaise > bill.openPaise) throw new ApiError(400, `Bill ${bill.orderNo} has only ₹${(bill.openPaise / 100).toFixed(2)} open`)
        sum += a.amountPaise
      }
      if (sum > input.amountPaise) throw new ApiError(400, 'The split is more than the amount received')
      allocations = input.allocations
    } else {
      allocations = allocateOldestFirst(input.amountPaise, open).allocations
    }
    const [p] = await q.query<{ id: string }>(
      `insert into payments (store_id, customer_id, amount_paise, mode, reference, received_on, note, created_by)
       values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
      [storeId, input.customerId, input.amountPaise, input.mode, input.reference ?? null, input.receivedOn, input.note ?? null, actorId])
    for (const a of allocations) {
      await q.query('insert into payment_allocations (payment_id, order_id, store_id, amount_paise) values ($1, $2, $3, $4)', [p.id, a.orderId, storeId, a.amountPaise])
    }
    await q.query(
      `insert into ledger_entries (store_id, customer_id, kind, amount_paise, payment_id, entry_date, note, created_by) values ($1, $2, 'payment', $3, $4, $5, $6, $7)`,
      [storeId, input.customerId, -input.amountPaise, p.id, input.receivedOn, `${input.mode.toUpperCase()}${input.reference ? ` · ${input.reference}` : ''}`, actorId])
    await refreshPaymentStatus(q, storeId, allocations.map((a) => a.orderId))
    await audit(q, { actorType: 'admin', actorId, storeId, action: 'payment.record', targetType: 'payment', targetId: p.id, after: { ...input, allocations } })
    return { id: p.id, allocated: allocations.reduce((s, a) => s + a.amountPaise, 0) }
  })
}

/** A wrong payment is never deleted: it is voided with a reason and reversed in the ledger. */
export async function voidPayment(db: Db, storeId: string, paymentId: string, reason: string, actorId: string) {
  await db.tx(async (q) => {
    const [p] = await q.query<{ id: string; customer_id: string; amount_paise: number; status: string }>(
      'select id, customer_id, amount_paise, status from payments where store_id = $1 and id = $2 for update', [storeId, paymentId])
    if (!p) throw new ApiError(404, 'Payment not found')
    if (p.status === 'void') throw new ApiError(409, 'This payment is already void')
    const orders = await q.query<{ order_id: string }>('delete from payment_allocations where store_id = $1 and payment_id = $2 returning order_id', [storeId, paymentId])
    await q.query(`update payments set status = 'void', void_reason = $3 where store_id = $1 and id = $2`, [storeId, paymentId, reason])
    const [entry] = await q.query<{ id: string }>(`select id from ledger_entries where store_id = $1 and payment_id = $2 and kind = 'payment'`, [storeId, paymentId])
    await q.query(
      `insert into ledger_entries (store_id, customer_id, kind, amount_paise, payment_id, reverses_id, entry_date, note, created_by)
       values ($1, $2, 'reversal', $3, $4, $5, current_date, $6, $7)`,
      [storeId, p.customer_id, Number(p.amount_paise), paymentId, entry?.id ?? null, `Payment voided: ${reason}`, actorId])
    await refreshPaymentStatus(q, storeId, orders.map((o) => o.order_id))
    await audit(q, { actorType: 'admin', actorId, storeId, action: 'payment.void', targetType: 'payment', targetId: paymentId, after: { reason } })
  })
}

/** Ledger with a running balance, oldest first. */
export async function customerLedger(q: Queryable, storeId: string, customerId: string) {
  const rows = await q.query<any>(
    `select l.*, o.order_no, p.mode, p.reference, p.status as payment_state from ledger_entries l
     left join orders o on o.id = l.order_id left join payments p on p.id = l.payment_id
     where l.store_id = $1 and l.customer_id = $2 order by l.entry_date, l.created_at`, [storeId, customerId])
  let running = 0
  const entries = rows.map((r) => {
    running += Number(r.amount_paise)
    return { ...r, amount_paise: Number(r.amount_paise), balance_paise: running }
  })
  const open = await openBills(q, storeId, customerId)
  const payments = await q.query<any>(
    `select p.*, coalesce((select sum(amount_paise) from payment_allocations a where a.payment_id = p.id), 0)::bigint as allocated
     from payments p where p.store_id = $1 and p.customer_id = $2 order by p.received_on desc, p.created_at desc`, [storeId, customerId])
  return { entries, balancePaise: running, open, payments }
}

/** Receivables for the Accounts page: totals, ageing buckets, and who owes the most. */
export async function receivables(q: Queryable, storeId: string, now = new Date()) {
  const bills = await q.query<{ customer_id: string; placed_at: Date; open: number }>(
    `select o.customer_id, o.placed_at, (o.total_paise - coalesce((select sum(amount_paise) from payment_allocations a where a.order_id = o.id), 0))::bigint as open
     from orders o where o.store_id = $1 and o.status not in ('pending', 'cancelled', 'returned') and exists (select 1 from invoices iv where iv.order_id = o.id)`, [storeId])
  const buckets: Record<AgeBucket, number> = { '0-30': 0, '31-60': 0, '61-90': 0, '90+': 0 }
  for (const b of bills) if (Number(b.open) > 0) buckets[ageBucket(new Date(b.placed_at), now)] += Number(b.open)
  const [t] = await q.query<any>(
    `select coalesce(sum(amount_paise), 0)::bigint as balance,
       coalesce(-sum(amount_paise) filter (where kind = 'payment' and date_trunc('month', entry_date) = date_trunc('month', (now() at time zone 'Asia/Kolkata')::date)), 0)::bigint as collected_month,
       coalesce(sum(amount_paise) filter (where kind = 'reversal' and date_trunc('month', entry_date) = date_trunc('month', (now() at time zone 'Asia/Kolkata')::date)), 0)::bigint as reversed_month
     from ledger_entries where store_id = $1`, [storeId])
  const [{ advance }] = await q.query<{ advance: number }>(
    `select coalesce(-sum(b), 0)::bigint as advance from (select sum(amount_paise) as b from ledger_entries where store_id = $1 group by customer_id) x where b < 0`, [storeId])
  const recent = await q.query<any>(
    `select p.id, p.amount_paise, p.mode, p.reference, p.received_on, p.status, c.name, c.company_name, c.id as customer_id
     from payments p join customers c on c.id = p.customer_id where p.store_id = $1 order by p.created_at desc limit 8`, [storeId])
  const overdue = buckets['31-60'] + buckets['61-90'] + buckets['90+']
  return {
    receivablePaise: Number(t.balance) + Number(advance), // money still to come (advances shown apart)
    advancePaise: Number(advance), collectedMonthPaise: Number(t.collected_month) - Number(t.reversed_month), overduePaise: overdue, buckets, recent,
  }
}

export { paymentStatusFor }
