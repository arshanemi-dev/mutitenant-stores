'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Building2, ChevronRight, Lock, Save, UserRound } from 'lucide-react'
import { api, errorText, fieldErrors } from '@/lib/client/api'
import { useToast } from '@/components/ui/Toast'
import { BuyerDetailsForm, buyerPayload, F, storeInput, toAddr, type BuyerDetails } from '@/components/store/BuyerDetailsForm'

type Initial = { companyName: string; contactName: string; gstin: string; email: string; billing: any; shipping: any }

export function AccountForm({ login, seller, initial }: { login: { mobile: string | null; email: string | null }; seller: string; initial: Initial }) {
  const router = useRouter()
  const toast = useToast()
  const start = (): BuyerDetails => ({
    companyName: initial.companyName, contactName: initial.contactName, gstin: initial.gstin, email: initial.email,
    billing: toAddr(initial.billing), sameAsBilling: !initial.shipping, shipping: toAddr(initial.shipping),
  })
  const [details, setDetails] = useState<BuyerDetails>(start)
  const [saved, setSaved] = useState(() => JSON.stringify(start()))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const dirty = JSON.stringify(details) !== saved
  // An email login keeps its email: it is how they log in.
  const emailLocked = !login.mobile

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setErrors({})
    try {
      await api('/api/store/me', { method: 'PATCH', body: { buyer: buyerPayload(emailLocked ? { ...details, email: login.email ?? '' } : details) } })
      setSaved(JSON.stringify(details))
      toast.success('Your details are saved', 'They fill in automatically on your next order.')
      router.refresh()
    } catch (err) {
      setErrors(fieldErrors(err))
      toast.error('Could not save', errorText(err))
    } finally { setBusy(false) }
  }

  return (
    <form onSubmit={save} className="mx-auto max-w-3xl px-4 py-8 sm:px-6 sm:py-10" noValidate>
      <div className="flex items-center gap-3">
        <span className="grid size-11 place-items-center rounded-st-lg bg-st-primary/10 text-st-primary"><UserRound className="size-5" /></span>
        <div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">My details</h1>
          <p className="text-sm text-st-muted">Used on your quotations and bills. Change them any time.</p>
        </div>
      </div>

      <section className="mt-6 rounded-st-lg border border-st-border bg-st-card p-5 sm:p-6">
        <F label="Login" hint="This is how you log in, so it can’t be changed here.">
          <div className="relative">
            <input className={storeInput()} value={login.mobile ?? login.email ?? ''} readOnly disabled aria-readonly />
            <Lock className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-st-muted" />
          </div>
        </F>
      </section>

      <section className="mt-4 rounded-st-lg border border-st-border bg-st-card p-5 sm:p-6">
        <BuyerDetailsForm value={emailLocked ? { ...details, email: login.email ?? '' } : details} onChange={setDetails} errors={errors} />
      </section>

      <Link href="/about" className="mt-4 flex items-center gap-3 rounded-st-lg border border-st-border bg-st-card p-4 transition hover:border-st-primary/50">
        <Building2 className="size-5 text-st-primary" />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium">Company details · {seller}</span>
          <span className="block text-xs text-st-muted">The seller’s details — shown for your information, not editable</span>
        </span>
        <ChevronRight className="size-4 text-st-muted" />
      </Link>

      <div className="sticky bottom-0 mt-6 -mx-4 flex items-center justify-end gap-3 border-t border-st-border bg-st-surface/95 px-4 py-3 backdrop-blur sm:mx-0 sm:rounded-st-lg sm:border">
        {dirty && <span className="mr-auto text-sm text-st-muted">You have unsaved changes</span>}
        <button type="submit" disabled={busy || !dirty} className="inline-flex h-11 items-center gap-2 rounded-st bg-st-primary px-5 text-sm font-semibold text-st-on-primary transition hover:brightness-110 disabled:opacity-50">
          <Save className="size-4" /> {busy ? 'Saving…' : 'Save details'}
        </button>
      </div>
    </form>
  )
}
