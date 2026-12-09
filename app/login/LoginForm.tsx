'use client'

import { useEffect, useState } from 'react'
import { ArrowLeft, Eye, EyeOff, Lock, ShieldCheck } from 'lucide-react'
import { api, errorText, fieldErrors } from '@/lib/client/api'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Field'
import { OtpInput } from '@/components/ui/OtpInput'

type Otp = { challengeId: string; sentTo: string; channel: string; reason: string }

export function LoginForm({ dev }: { dev: boolean }) {
  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [otp, setOtp] = useState<Otp | null>(null)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [fields, setFields] = useState<Record<string, string>>({})
  const [wait, setWait] = useState(0)

  useEffect(() => {
    if (wait <= 0) return
    const t = setTimeout(() => setWait((w) => w - 1), 1000)
    return () => clearTimeout(t)
  }, [wait])

  async function login(e?: React.FormEvent) {
    e?.preventDefault()
    setBusy(true); setError(''); setFields({})
    try {
      const r = await api<{ step: 'otp' | 'done'; redirect?: string } & Otp>('/api/auth/login', { body: { identifier, password } })
      if (r.step === 'done') { window.location.assign(r.redirect!); return }
      setOtp(r); setCode(''); setWait(30)
    } catch (err) {
      setError(errorText(err)); setFields(fieldErrors(err))
    } finally { setBusy(false) }
  }

  async function verify(value = code) {
    if (!otp || value.length !== 6) return
    setBusy(true); setError('')
    try {
      const r = await api<{ redirect: string }>('/api/auth/login/verify', { body: { challengeId: otp.challengeId, code: value } })
      window.location.assign(r.redirect)
    } catch (err) {
      setError(errorText(err)); setCode('')
      setBusy(false)
    }
  }

  if (otp) {
    return (
      <div className="animate-pop-in">
        <button onClick={() => { setOtp(null); setError('') }} className="mb-8 inline-flex items-center gap-1.5 text-sm font-medium text-zinc-500 hover:text-zinc-900">
          <ArrowLeft className="size-4" /> Back
        </button>
        <span className="mb-5 grid size-12 place-items-center rounded-2xl bg-indigo-50 text-indigo-600"><ShieldCheck className="size-6" /></span>
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">Check your {otp.channel === 'email' ? 'email' : 'WhatsApp'}</h1>
        <p className="mt-2 text-sm text-zinc-500">
          {otp.reason === 'master' ? 'For the master account we always ask for a code.' : 'This is a new device, so we need to confirm it’s you.'} We sent a 6-digit code to <b className="font-semibold text-zinc-800">{otp.sentTo}</b>.
        </p>
        <form className="mt-8 space-y-5" onSubmit={(e) => { e.preventDefault(); verify() }}>
          <OtpInput value={code} onChange={setCode} onComplete={verify} disabled={busy} error={!!error} />
          {error && <p className="text-sm font-medium text-rose-600" role="alert">{error}</p>}
          <Button type="submit" full size="lg" loading={busy} disabled={code.length !== 6}>Verify and log in</Button>
        </form>
        <p className="mt-6 text-center text-sm text-zinc-500">
          Didn’t get it?{' '}
          {wait > 0 ? <span className="tabular-nums">Resend in 0:{String(wait).padStart(2, '0')}</span> : <button className="font-medium text-indigo-600 hover:text-indigo-500" onClick={() => login()}>Send a new code</button>}
        </p>
        {dev && <DevHint />}
      </div>
    )
  }

  return (
    <div className="animate-pop-in">
      <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">Welcome back</h1>
      <p className="mt-2 text-sm text-zinc-500">Log in to manage your stores, orders and bills.</p>
      <form className="mt-8 space-y-4" onSubmit={login} noValidate>
        <Input label="Email or mobile number" autoComplete="username" value={identifier} onChange={(e) => setIdentifier(e.target.value)} placeholder="you@company.com" error={fields.identifier} required autoFocus />
        <Input
          label="Password" type={show ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} error={fields.password} required
          suffix={<button type="button" onClick={() => setShow((s) => !s)} className="pointer-events-auto -mr-1 rounded p-1 text-zinc-400 hover:text-zinc-700" aria-label={show ? 'Hide password' : 'Show password'}>{show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}</button>}
        />
        {error && <p className="rounded-lg bg-rose-50 px-3 py-2.5 text-sm font-medium text-rose-700" role="alert">{error}</p>}
        <Button type="submit" full size="lg" loading={busy} icon={<Lock className="size-4" />}>Log in</Button>
      </form>
      <p className="mt-8 text-center text-[13px] text-zinc-500">New store owner? Accounts are made by the platform team. You’ll get an invite link on WhatsApp and email.</p>
      {dev && <DevHint login />}
    </div>
  )
}

function DevHint({ login }: { login?: boolean }) {
  return (
    <div className="mt-8 rounded-xl border border-dashed border-amber-300 bg-amber-50/60 p-4 text-[13px] text-amber-900">
      <p className="font-semibold">Development mode</p>
      {login ? (
        <p className="mt-1">Master: <code>master@demo.local</code> / <code>Master@12345</code><br />Admin: <code>admin@demo.local</code> / <code>Admin@12345</code></p>
      ) : (
        <p className="mt-1">No WhatsApp/SMS provider is set up, so codes go to the <a className="font-semibold underline" href="/dev/outbox" target="_blank">dev inbox</a>.</p>
      )}
    </div>
  )
}
