'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Download, FileCheck2, FileText, MessageCircle } from 'lucide-react'
import { api, errorText, fieldErrors } from '@/lib/client/api'
import { Button } from '@/components/ui/Button'
import { Card, CardBody, CardHeader } from '@/components/ui/Card'
import { Input } from '@/components/ui/Field'
import { useToast } from '@/components/ui/Toast'
import { CopyLink } from './QuoteEditor'

/** The invoice number box (always there) and the bill: no bill yet → "Save invoice & make bill". */
export function InvoiceCard({ storeSlug, orderId, invoiceNo, suggested, billUrl, buyerMobile, orderNo, totalText }: {
  storeSlug: string; orderId: string; invoiceNo: string | null; suggested: string; billUrl: string | null; buyerMobile: string | null; orderNo: string; totalText: string
}) {
  const router = useRouter()
  const toast = useToast()
  const [value, setValue] = useState(invoiceNo ?? suggested)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const saved = !!invoiceNo
  const changed = value.trim().toUpperCase() !== (invoiceNo ?? '')
  async function save() {
    setBusy(true); setError('')
    try {
      const r = await api<{ created: boolean; invoiceNo: string }>(`/api/admin/${storeSlug}/orders/${orderId}/invoice`, { body: { invoiceNo: value } })
      toast.success(r.created ? `Bill ${r.invoiceNo} made` : `Invoice number changed to ${r.invoiceNo}`, r.created ? 'Share it with the buyer below.' : undefined)
      router.refresh()
    } catch (e) { setError(fieldErrors(e).invoiceNo ?? errorText(e)) } finally { setBusy(false) }
  }
  const bill = `/api/admin/${storeSlug}/orders/${orderId}/bill`
  const wa = billUrl ? `https://wa.me/${buyerMobile ? buyerMobile.replace(/\D/g, '') : ''}?text=${encodeURIComponent(`Bill ${invoiceNo} for order ${orderNo} — ${totalText}\n${billUrl}`)}` : null
  return (
    <Card className={saved ? '' : 'ring-2 ring-indigo-500/30'}>
      <CardHeader title={<span className="inline-flex items-center gap-2"><FileCheck2 className="size-4 text-zinc-400" /> {saved ? 'Bill' : 'Make the bill'}</span>}
        description={saved ? 'You can still correct the invoice number.' : 'The buyer confirmed. The next number is filled in (last + 1) — change it if you need to.'} />
      <CardBody className="space-y-4">
        <div className="flex items-start gap-2">
          <Input label="Invoice number" value={value} onChange={(e) => { setValue(e.target.value.toUpperCase().slice(0, 16)); setError('') }} error={error} className="font-mono" fieldClassName="flex-1" />
          {saved && <Button className="mt-[26px]" variant="outline" loading={busy} disabled={!changed || !value.trim()} onClick={save}>Update</Button>}
        </div>
        {!saved && <Button full loading={busy} disabled={!value.trim()} onClick={save} icon={<FileCheck2 className="size-4" />}>Save invoice & make bill</Button>}
        {saved && (
          <div className="grid gap-2">
            <div className="grid grid-cols-2 gap-2">
              <Button variant="outline" href={bill} icon={<FileText className="size-4" />}>View</Button>
              <a href={`${bill}?download=1`} className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-zinc-200 bg-white text-sm font-medium text-zinc-800 shadow-xs hover:bg-zinc-50"><Download className="size-4" /> PDF</a>
            </div>
            {wa && <a href={wa} target="_blank" rel="noopener" className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-[#25D366] text-sm font-medium text-white hover:brightness-95"><MessageCircle className="size-4" /> Share bill on WhatsApp</a>}
            {billUrl && <CopyLink url={billUrl} label="Copy bill link" />}
          </div>
        )}
      </CardBody>
    </Card>
  )
}
