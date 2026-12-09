'use client'

import { useRouter } from 'next/navigation'
import { FileText, Landmark, MessageCircle } from 'lucide-react'
import { useForm } from '@/lib/client/useForm'
import { Button } from '@/components/ui/Button'
import { Card, CardBody, CardHeader } from '@/components/ui/Card'
import { Input, Select, Textarea } from '@/components/ui/Field'
import { Switch } from '@/components/ui/Switch'
import { useToast } from '@/components/ui/Toast'
import type { BillSettings } from '@/lib/shared/schemas'

export function BillSettingsForm({ storeSlug, bill, hasGstin, nextNo }: { storeSlug: string; bill: BillSettings; hasGstin: boolean; nextNo: string }) {
  const router = useRouter()
  const toast = useToast()
  const f = useForm({
    title: bill.title, prefix: bill.prefix, priceMode: bill.priceMode, roundOff: bill.roundOff, accountName: bill.accountName ?? '', accountNo: bill.accountNo ?? '', ifsc: bill.ifsc ?? '',
    bankName: bill.bankName ?? '', upiId: bill.upiId ?? '', terms: bill.terms ?? '', paymentNote: bill.paymentNote ?? '', sendToCustomer: bill.sendToCustomer, sendToAdmin: bill.sendToAdmin,
  })
  const v = f.values
  const e = (k: string) => f.errors[`data.${k}`]
  async function save() {
    const r = await f.submit(`/api/admin/${storeSlug}/settings`, { section: 'bill', data: v }, 'PATCH')
    if (r) { toast.success('Bill settings saved', 'New bills use them. Old bills never change.'); router.refresh() }
  }
  return (
    <div className="grid gap-6 xl:grid-cols-[1fr_340px]">
      <div className="space-y-6">
        <Card>
          <CardHeader title={<span className="inline-flex items-center gap-2"><FileText className="size-4 text-zinc-400" /> Bill format</span>} />
          <CardBody className="grid gap-4 sm:grid-cols-2">
            <Select label="Bill title" value={v.title} onChange={(x) => f.set('title', x.target.value as typeof v.title)} hint={!hasGstin ? 'Without a GSTIN no GST is charged, and “Tax Invoice” prints as “Bill”.' : undefined}>
              <option>Tax Invoice</option><option>Proforma Invoice</option><option>Estimate</option><option>Bill</option>
            </Select>
            <Input label="Bill number prefix" value={v.prefix} onChange={(x) => f.set('prefix', x.target.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4))} error={e('prefix')} hint={`Next bill: ${nextNo.replace(/^[A-Z]+/, v.prefix || 'X')}`} />
            <Select label="Prices you enter" value={v.priceMode} onChange={(x) => f.set('priceMode', x.target.value as typeof v.priceMode)}>
              <option value="exclusive">Before GST (GST added on the bill)</option>
              <option value="inclusive">Including GST</option>
            </Select>
            <div className="flex items-end pb-1"><Switch checked={v.roundOff} onChange={(x) => f.set('roundOff', x)} label="Round off the total" description="To the nearest rupee" /></div>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title={<span className="inline-flex items-center gap-2"><Landmark className="size-4 text-zinc-400" /> Payment details on the bill</span>} description="A UPI QR code with the bill amount is printed when you add a UPI ID." />
          <CardBody className="grid gap-4 sm:grid-cols-2">
            <Input label="Account name" value={v.accountName} onChange={(x) => f.set('accountName', x.target.value)} error={e('accountName')} />
            <Input label="Account number" value={v.accountNo} onChange={(x) => f.set('accountNo', x.target.value.replace(/\D/g, ''))} error={e('accountNo')} inputMode="numeric" />
            <Input label="IFSC" value={v.ifsc} onChange={(x) => f.set('ifsc', x.target.value.toUpperCase())} error={e('ifsc')} className="font-mono uppercase" />
            <Input label="Bank and branch" value={v.bankName} onChange={(x) => f.set('bankName', x.target.value)} error={e('bankName')} />
            <Input label="UPI ID" value={v.upiId} onChange={(x) => f.set('upiId', x.target.value.trim())} error={e('upiId')} placeholder="yourname@bank" fieldClassName="sm:col-span-2" />
            <Input label="Payment note" value={v.paymentNote} onChange={(x) => f.set('paymentNote', x.target.value)} error={e('paymentNote')} fieldClassName="sm:col-span-2" placeholder="Please share the payment screenshot on WhatsApp." />
            <Textarea label="Terms and conditions" rows={4} value={v.terms} onChange={(x) => f.set('terms', x.target.value)} error={e('terms')} fieldClassName="sm:col-span-2" />
          </CardBody>
        </Card>
      </div>
      <div className="space-y-6 xl:sticky xl:top-20 xl:h-fit">
        <Card>
          <CardHeader title={<span className="inline-flex items-center gap-2"><MessageCircle className="size-4 text-zinc-400" /> Who gets each bill</span>} description="Your verified seller managers always get it." />
          <CardBody className="space-y-4">
            <Switch checked={v.sendToAdmin} onChange={(x) => f.set('sendToAdmin', x)} label="Me (my WhatsApp)" />
            <Switch checked={v.sendToCustomer} onChange={(x) => f.set('sendToCustomer', x)} label="The customer" description="To the mobile they logged in with" />
          </CardBody>
        </Card>
        {f.error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">{f.error}</p>}
        <Button full loading={f.busy} disabled={!f.dirty} onClick={save}>Save bill settings</Button>
      </div>
    </div>
  )
}
