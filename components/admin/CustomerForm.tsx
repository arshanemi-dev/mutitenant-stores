'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Pencil, UserPlus } from 'lucide-react'
import { useForm } from '@/lib/client/useForm'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { Input } from '@/components/ui/Field'
import { Switch } from '@/components/ui/Switch'
import { useToast } from '@/components/ui/Toast'
import { AddressFields, emptyAddress, type AddressValue } from '@/components/forms/AddressFields'
import { GstinInput } from '@/components/forms/GstinInput'

type V = { name: string; companyName: string; gstin: string; mobile: string; email: string; billing: AddressValue; blocked: boolean }

export function CustomerFormButton({ storeSlug, customer }: { storeSlug: string; customer?: { id: string } & Partial<V> }) {
  const router = useRouter()
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const f = useForm<V>({ name: '', companyName: '', gstin: '', mobile: '', email: '', blocked: false, ...customer, billing: customer?.billing ?? emptyAddress })
  const v = f.values
  const hasAddress = Object.values(v.billing).some(Boolean)
  async function save() {
    const payload = { name: v.name, companyName: v.companyName, gstin: v.gstin, mobile: v.mobile, email: v.email, billing: hasAddress ? v.billing : null, ...(customer ? { status: v.blocked ? 'blocked' : 'active' } : {}) }
    const r = await f.submit<{ id?: string }>(customer ? `/api/admin/${storeSlug}/customers/${customer.id}` : `/api/admin/${storeSlug}/customers`, payload, customer ? 'PATCH' : 'POST')
    if (!r) return
    toast.success(customer ? 'Customer saved' : 'Customer added')
    setOpen(false)
    if (r.id) router.push(`/admin/${storeSlug}/customers/${r.id}`); else router.refresh()
  }
  return (
    <>
      {customer ? <Button variant="outline" icon={<Pencil className="size-4" />} onClick={() => setOpen(true)}>Edit</Button> : <Button icon={<UserPlus className="size-4" />} onClick={() => setOpen(true)}>Add customer</Button>}
      <Modal open={open} onClose={() => setOpen(false)} title={customer ? 'Edit customer' : 'Add customer'} description="The customer can log in to your store with this mobile or email — no password needed." size="lg"
        footer={<><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button loading={f.busy} onClick={save}>{customer ? 'Save' : 'Add customer'}</Button></>}>
        <div className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="Contact name" {...f.bind('name')} required />
            <Input label="Company" {...f.bind('companyName')} />
            <Input label="Mobile" {...f.bind('mobile')} inputMode="tel" prefix="+91" hint="Mobile or email is needed" />
            <Input label="Email" type="email" {...f.bind('email')} />
            <div className="sm:col-span-2"><GstinInput value={v.gstin} onChange={(x) => f.set('gstin', x)} error={f.errors.gstin} onState={(s) => !v.billing.stateCode && f.set('billing', { ...v.billing, stateCode: s })} /></div>
          </div>
          <div>
            <p className="mb-3 text-sm font-medium text-zinc-800">Billing address <span className="font-normal text-zinc-500">(optional)</span></p>
            <AddressFields value={v.billing} onChange={(a) => f.set('billing', a)} errors={f.errors} prefix="billing" />
          </div>
          {customer && <Switch checked={v.blocked} onChange={(x) => f.set('blocked', x)} label="Block this customer" description="They are logged out and can’t log in or order." />}
          {f.error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">{f.error}</p>}
        </div>
      </Modal>
    </>
  )
}
