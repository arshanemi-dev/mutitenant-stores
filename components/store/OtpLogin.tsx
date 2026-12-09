'use client'

import { useEffect, useState } from 'react'
import { ArrowLeft, KeyRound, MessageCircle } from 'lucide-react'
import { api, errorText, fieldErrors } from '@/lib/client/api'
import { OtpInput } from '@/components/ui/OtpInput'
import { Spinner } from '@/components/ui/Spinner'

/** Log in with a mobile number (WhatsApp code) or email. A new number makes an account — no signup form. */
export function OtpLogin({ onDone, compact }: { onDone: () => void; compact?: boolean }) {
  const [identifier, setIdentifier] = useState('')
  const [sent, setSent] = useState<{ challengeId: string; identifier: string; sentTo: string; channel: string } | null>(null)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [wait, setWait] = useState(0)
  useEffect(() => { if (wait <= 0) return; const t = setTimeout(() => setWait((w) => w - 1), 1000); return () => clearTimeout(t) }, [wait])

  async function send(e?: React.FormEvent) {
    e?.preventDefault()
    setBusy(true); setError('')
    try { const r = await api<typeof sent & object>('/api/store/auth/send', { body: { identifier: sent?.identifier ?? identifier } }); setSent(r); setCode(''); setWait(30) }
    catch (err) { setError(fieldErrors(err).identifier ?? errorText(err)) } finally { setBusy(false) }
  }
  async function verify(value = code) {
    if (!sent || value.length !== 6) return
    setBusy(true); setError('')
    try { await api('/api/store/auth/verify', { body: { identifier: sent.identifier, challengeId: sent.challengeId, code: value } }); onDone() }
    catch (err) { setError(errorText(err)); setCode(''); setBusy(false) }
  }
  const input = 'h-12 w-full rounded-st border border-st-border bg-st-card px-4 text-base outline-none focus:border-st-primary focus:ring-4 focus:ring-st-primary/15'
  const button = 'flex h-12 w-full items-center justify-center gap-2 rounded-st bg-st-primary font-semibold text-st-on-primary shadow-lg shadow-st-primary/20 transition hover:brightness-110 disabled:opacity-50'

  if (!sent) return (
    <form onSubmit={send} className="space-y-4" noValidate>
      {!compact && <span className="grid size-12 place-items-center rounded-st-lg bg-st-primary/10 text-st-primary"><KeyRound className="size-6" /></span>}
      <div>
        <label htmlFor="ident" className="mb-1.5 block text-sm font-medium">Mobile number or email</label>
        <input id="ident" className={input} value={identifier} onChange={(e) => setIdentifier(e.target.value)} placeholder="98765 43210" autoComplete="tel" autoFocus inputMode="email" aria-invalid={!!error || undefined} />
        <p className="mt-1.5 text-xs text-st-muted">We send a 6-digit code on WhatsApp (or email). No password, no signup.</p>
      </div>
      {error && <p className="text-sm font-medium text-rose-600" role="alert">{error}</p>}
      <button className={button} disabled={busy || identifier.trim().length < 5}>{busy ? <Spinner /> : <MessageCircle className="size-5" />} Send code</button>
    </form>
  )
  return (
    <div className="space-y-4">
      <button onClick={() => { setSent(null); setError('') }} className="inline-flex items-center gap-1.5 text-sm text-st-muted hover:text-st-text"><ArrowLeft className="size-4" /> Change number</button>
      <p className="text-sm">Enter the code sent on {sent.channel === 'email' ? 'email' : 'WhatsApp'} to <b>{sent.sentTo}</b></p>
      <OtpInput value={code} onChange={setCode} onComplete={verify} disabled={busy} error={!!error} />
      {error && <p className="text-sm font-medium text-rose-600" role="alert">{error}</p>}
      <button onClick={() => verify()} className={button} disabled={busy || code.length !== 6}>{busy && <Spinner />} Verify and continue</button>
      <p className="text-center text-sm text-st-muted">{wait > 0 ? <span className="tabular-nums">Resend in 0:{String(wait).padStart(2, '0')}</span> : <button onClick={() => send()} className="font-medium text-st-primary hover:underline">Send a new code</button>}</p>
    </div>
  )
}
