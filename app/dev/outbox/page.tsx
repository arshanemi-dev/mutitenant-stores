import { notFound } from 'next/navigation'
import { MessageSquare } from 'lucide-react'
import { isDev } from '@/lib/server/env'
import { getDb } from '@/lib/server/db'
import { decrypt } from '@/lib/server/security/crypto'
import { formatDate } from '@/lib/shared/text'
import { Badge } from '@/components/ui/Badge'
import { Card, EmptyState } from '@/components/ui/Card'
import { AutoRefresh } from './AutoRefresh'

export const metadata = { title: 'Dev inbox' }

// Messages saved under an older DATA_ENCRYPTION_KEY can't be opened any more: show the masked number.
const recipient = (m: { to_enc: string; to_masked: string }) => {
  try { return decrypt(m.to_enc) } catch { return m.to_masked }
}
export const dynamic = 'force-dynamic'

// Development only: shows the WhatsApp / SMS / email messages the app would send.
export default async function DevOutbox() {
  if (!isDev) notFound()
  const db = await getDb()
  const rows = await db.query<any>('select * from notification_outbox order by created_at desc limit 60')
  return (
    <div className="mx-auto max-w-4xl px-4 py-10">
      <AutoRefresh />
      <div className="mb-6 flex items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Dev inbox</h1>
          <p className="mt-1 text-sm text-zinc-500">Messages the app sends. Shown only in development. Refreshes every 3 seconds.</p>
        </div>
      </div>
      <Card className="divide-y divide-zinc-100">
        {rows.length === 0 && <EmptyState icon={<MessageSquare className="size-5" />} title="No messages yet" description="Ask for a login code and it will show up here." />}
        {rows.map((m) => (
          <div key={m.id} className="flex flex-col gap-2 px-5 py-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={m.channel === 'email' ? 'blue' : 'green'}>{m.channel}</Badge>
                <span className="text-sm font-medium">{m.template}</span>
                <span className="text-sm text-zinc-500">→ {recipient(m)}</span>
              </div>
              {m.template === 'otp' ? (
                <p className="mt-2 text-sm">Code: <span className="rounded-md bg-zinc-900 px-2 py-0.5 font-mono text-base font-semibold tracking-[0.3em] text-white">{m.payload.code}</span> <span className="ml-2 text-zinc-500">({m.payload.purpose})</span></p>
              ) : (
                <pre className="mt-2 max-w-full overflow-x-auto whitespace-pre-wrap break-all rounded-lg bg-zinc-50 p-3 text-xs text-zinc-700">{JSON.stringify(m.payload, null, 2)}</pre>
              )}
              {m.payload?.link && <a className="mt-2 inline-block text-sm font-medium text-indigo-600 hover:underline" href={m.payload.link} target="_blank">Open link →</a>}
            </div>
            <div className="shrink-0 text-right text-xs text-zinc-500">
              <div>{formatDate(m.created_at, true)}</div>
              <div className="mt-1"><Badge tone={m.status === 'sent' ? 'green' : m.status === 'dead' ? 'red' : 'amber'}>{m.status}</Badge></div>
            </div>
          </div>
        ))}
      </Card>
    </div>
  )
}
