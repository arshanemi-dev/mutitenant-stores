'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Building2, Send, UserRound } from 'lucide-react'
import { useForm } from '@/lib/client/useForm'
import { useToast } from '@/components/ui/Toast'
import { Button } from '@/components/ui/Button'
import { Card, CardBody, CardHeader } from '@/components/ui/Card'
import { Input } from '@/components/ui/Field'
import { AddressFields } from '@/components/forms/AddressFields'
import { GstinInput } from '@/components/forms/GstinInput'
import { InviteLinkModal } from './[id]/AdminActions'

type Values = { name: string; mobile: string; email: string; companyName: string; gstin: string; pan: string; address1: string; address2: string; city: string; stateCode: string; pincode: string }

export function AdminForm({ adminId, initial, invited }: { adminId?: string; initial?: Partial<Values>; invited?: boolean }) {
  const router = useRouter()
  const toast = useToast()
  const f = useForm<Values>({ name: '', mobile: '', email: '', companyName: '', gstin: '', pan: '', address1: '', address2: '', city: '', stateCode: '', pincode: '', ...initial })
  const v = f.values
  const editing = !!adminId
  const [created, setCreated] = useState<{ id: string; inviteUrl: string } | null>(null)

  async function save(e: React.FormEvent) {
    e.preventDefault()
    const company = { companyName: v.companyName, gstin: v.gstin, pan: v.pan, address1: v.address1, address2: v.address2, city: v.city, stateCode: v.stateCode, pincode: v.pincode }
    if (editing) {
      const r = await f.submit(`/api/master/admins/${adminId}`, { action: 'company', data: { ...company, name: v.name } }, 'PATCH')
      if (r) { toast.success('Company details saved'); router.refresh() }
      return
    }
    const r = await f.submit<{ id: string; inviteUrl: string }>('/api/master/admins', { ...company, name: v.name, mobile: v.mobile, email: v.email })
    if (r) { toast.success('Admin created'); setCreated(r) }
  }

  const errs = Object.fromEntries(Object.entries(f.errors).map(([k, val]) => [k.replace(/^data\./, ''), val]))
  return (
    <form onSubmit={save} className="space-y-6" noValidate>
      <Card>
        <CardHeader title={<span className="inline-flex items-center gap-2"><UserRound className="size-4 text-zinc-400" /> Person</span>} description={editing ? 'Mobile and email are verified by OTP and can’t be changed here.' : 'Both numbers get an OTP during the invite.'} />
        <CardBody className="grid gap-4 sm:grid-cols-3">
          <Input label="Full name" {...f.bind('name')} error={errs.name} required autoComplete="name" />
          <Input label="Mobile (WhatsApp)" {...f.bind('mobile')} error={errs.mobile} required disabled={editing} inputMode="tel" prefix={editing ? undefined : '+91'} placeholder="98765 43210" />
          <Input label="Email" type="email" {...f.bind('email')} error={errs.email} required disabled={editing} autoComplete="email" />
        </CardBody>
      </Card>
      <Card>
        <CardHeader title={<span className="inline-flex items-center gap-2"><Building2 className="size-4 text-zinc-400" /> Company</span>} description="Printed on every bill of this admin’s stores." />
        <CardBody className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <Input label="Company name" {...f.bind('companyName')} error={errs.companyName} required fieldClassName="sm:col-span-3" />
            <div className="sm:col-span-2"><GstinInput value={v.gstin} onChange={(x) => f.set('gstin', x)} error={errs.gstin} onState={(s) => !v.stateCode && f.set('stateCode', s)} /></div>
            <Input label="PAN" value={v.pan} onChange={(e) => f.set('pan', e.target.value.toUpperCase().slice(0, 10))} error={errs.pan} className="font-mono uppercase" placeholder="ABCDE1234F" />
          </div>
          <AddressFields value={v} onChange={(a) => f.setValues((x) => ({ ...x, ...a }))} errors={errs} />
        </CardBody>
      </Card>
      {f.error && <p className="rounded-lg bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700" role="alert">{f.error}</p>}
      <div className="sticky bottom-0 -mx-4 flex justify-end gap-2 border-t border-zinc-200 bg-white/90 px-4 py-3 backdrop-blur sm:mx-0 sm:rounded-xl sm:border">
        <Button variant="outline" onClick={() => router.back()}>Cancel</Button>
        <Button type="submit" loading={f.busy} icon={editing ? undefined : <Send className="size-4" />}>{editing ? 'Save details' : 'Create and send invite'}</Button>
      </div>
      {invited && null}
      <InviteLinkModal link={created?.inviteUrl ?? ''} onClose={() => created && router.push(`/master/admins/${created.id}`)} />
    </form>
  )
}
