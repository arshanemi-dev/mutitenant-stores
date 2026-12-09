'use client'

import { Input, Select } from '@/components/ui/Field'
import { STATES } from '@/lib/shared/gstin'

export type AddressValue = { address1: string; address2: string; city: string; stateCode: string; pincode: string }
export const emptyAddress: AddressValue = { address1: '', address2: '', city: '', stateCode: '', pincode: '' }

export function StateSelect({ value, onChange, error, label = 'State', name }: { value: string; onChange: (v: string) => void; error?: string; label?: string; name?: string }) {
  return (
    <Select label={label} value={value} onChange={(e) => onChange(e.target.value)} error={error} required name={name} autoComplete="address-level1">
      <option value="">Pick a state</option>
      {STATES.map((s) => <option key={s.code} value={s.code}>{s.name} ({s.code})</option>)}
    </Select>
  )
}

/** Address 1, Address 2, City, State, Pincode. `errors` keys are prefixed, e.g. "billing.city". */
export function AddressFields({ value, onChange, errors = {}, prefix = '', autoPrefix = '' }: {
  value: AddressValue; onChange: (v: AddressValue) => void; errors?: Record<string, string>; prefix?: string; autoPrefix?: string
}) {
  const e = (k: string) => errors[prefix ? `${prefix}.${k}` : k]
  const set = (k: keyof AddressValue) => (ev: React.ChangeEvent<HTMLInputElement>) => onChange({ ...value, [k]: ev.target.value })
  const ac = (t: string) => (autoPrefix ? `${autoPrefix} ${t}` : t)
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Input label="Address line 1" value={value.address1} onChange={set('address1')} error={e('address1')} required autoComplete={ac('address-line1')} fieldClassName="sm:col-span-2" placeholder="Shop / building, street" />
      <Input label="Address line 2" value={value.address2} onChange={set('address2')} error={e('address2')} autoComplete={ac('address-line2')} fieldClassName="sm:col-span-2" placeholder="Area, landmark (optional)" />
      <Input label="City" value={value.city} onChange={set('city')} error={e('city')} required autoComplete={ac('address-level2')} />
      <Input label="Pincode" value={value.pincode} onChange={(ev) => onChange({ ...value, pincode: ev.target.value.replace(/\D/g, '').slice(0, 6) })} error={e('pincode')} required inputMode="numeric" autoComplete={ac('postal-code')} />
      <div className="sm:col-span-2"><StateSelect value={value.stateCode} onChange={(v) => onChange({ ...value, stateCode: v })} error={e('stateCode')} /></div>
    </div>
  )
}
