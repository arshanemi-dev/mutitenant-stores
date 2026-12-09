'use client'

import { useState } from 'react'
import { CheckCircle2, Eye, EyeOff, Mail, MessageCircle } from 'lucide-react'
import { api, errorText, fieldErrors } from '@/lib/client/api'
import { cn } from '@/lib/shared/cn'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Field'
import { OtpInput } from '@/components/ui/OtpInput'

type Channel = 'mobile' | 'email'

export function InviteFlow({ token, name, company, mobile, email, mobileDone, emailDone, dev }: {
  token: string; name: string; company: string; mobile: string; email: string; mobileDone: boolean; emailDone: boolean; dev: boolean
}) {
  const [done, setDone] = useState<Record<Channel, boolean>>({ mobile: mobileDone, email: emailDone })
  const [active, setActive] = useState<Channel | null>(mobileDone ? (emailDone ? null : 'email') : 'mobile')
  const [challenge, setChallenge] = useState<string | null>(null)
  const [code, setCode] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function send(channel: Channel) {
    setBusy(true); setError('')
    try { const r = await api<{ challengeId: string }>('/api/auth/invite', { body: { action: 'send', token, channel } }); setChallenge(r.challengeId); setActive(channel); setCode('') }
    catch (e) { setError(errorText(e)) } finally { setBusy(false) }
  }
  async function verify(value = code) {
    if (!active || !challenge || value.length !== 6) return
    setBusy(true); setError('')
    try {
      await api('/api/auth/invite', { body: { action: 'verify', token, channel: active, challengeId: challenge, code: value } })
      const next = { ...done, [active]: true }
      setDone(next); setChallenge(null); setCode('')
      setActive(!next.mobile ? 'mobile' : !next.email ? 'email' : null)
    } catch (e) { setError(errorText(e)); setCode('') } finally { setBusy(false) }
  }
  async function finish(e: React.FormEvent) {
    e.preventDefault()
    if (password !== confirm) { setError('The two passwords don’t match'); return }
    setBusy(true); setError('')
    try { const r = await api<{ redirect: string }>('/api/auth/invite', { body: { action: 'complete', token, password } }); window.location.assign(r.redirect) }
    catch (e2) { setError(fieldErrors(e2).password ?? errorText(e2)); setBusy(false) }
  }

  const steps: Array<{ key: Channel; label: string; to: string; icon: React.ReactNode }> = [
    { key: 'mobile', label: 'Verify WhatsApp number', to: mobile, icon: <MessageCircle className="size-4" /> },
    { key: 'email', label: 'Verify email', to: email, icon: <Mail className="size-4" /> },
  ]
  const ready = done.mobile && done.email
  return (
    <div className="animate-pop-in">
      <p className="text-sm font-medium text-indigo-600">{company}</p>
      <h1 className="mt-1 text-2xl font-semibold tracking-tight text-zinc-900">Welcome, {name.split(' ')[0]}</h1>
      <p className="mt-2 text-sm text-zinc-500">Three quick steps to open your store panel.</p>
      <ol className="mt-8 space-y-3">
        {steps.map((s, i) => (
          <li key={s.key} className={cn('rounded-xl border p-4 transition', active === s.key ? 'border-indigo-300 bg-indigo-50/40' : 'border-zinc-200')}>
            <div className="flex items-center gap-3">
              <span className={cn('grid size-7 place-items-center rounded-full text-xs font-semibold', done[s.key] ? 'bg-emerald-500 text-white' : 'bg-zinc-900 text-white')}>{done[s.key] ? <CheckCircle2 className="size-4" /> : i + 1}</span>
              <div className="min-w-0 flex-1"><p className="text-sm font-semibold text-zinc-900">{s.label}</p><p className="text-xs text-zinc-500">{s.to}</p></div>
              {!done[s.key] && active === s.key && !challenge && <Button size="sm" loading={busy} icon={s.icon} onClick={() => send(s.key)}>Send code</Button>}
            </div>
            {active === s.key && challenge && (
              <div className="mt-4 space-y-3">
                <OtpInput value={code} onChange={setCode} onComplete={verify} disabled={busy} error={!!error} />
                <div className="flex items-center justify-between">
                  <button className="text-xs font-medium text-indigo-600 hover:text-indigo-500" onClick={() => send(s.key)} disabled={busy}>Send again</button>
                  <Button size="sm" loading={busy} disabled={code.length !== 6} onClick={() => verify()}>Verify</Button>
                </div>
              </div>
            )}
          </li>
        ))}
        <li className={cn('rounded-xl border p-4', ready ? 'border-indigo-300 bg-indigo-50/40' : 'border-zinc-200 opacity-60')}>
          <div className="flex items-center gap-3">
            <span className="grid size-7 place-items-center rounded-full bg-zinc-900 text-xs font-semibold text-white">3</span>
            <p className="text-sm font-semibold text-zinc-900">Set your password</p>
          </div>
          {ready && (
            <form onSubmit={finish} className="mt-4 space-y-3">
              <Input type={show ? 'text' : 'password'} label="Password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" hint="At least 10 characters, with letters and numbers"
                suffix={<button type="button" onClick={() => setShow((x) => !x)} className="text-zinc-400 hover:text-zinc-700" aria-label={show ? 'Hide password' : 'Show password'}>{show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}</button>} />
              <Input type={show ? 'text' : 'password'} label="Type it again" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" />
              <Button type="submit" full loading={busy} disabled={password.length < 10}>Open my store panel</Button>
            </form>
          )}
        </li>
      </ol>
      {error && <p className="mt-4 rounded-lg bg-rose-50 px-3 py-2.5 text-sm font-medium text-rose-700" role="alert">{error}</p>}
      {dev && <p className="mt-6 rounded-xl border border-dashed border-amber-300 bg-amber-50/60 p-3 text-[13px] text-amber-900">Development: codes appear in the <a className="font-semibold underline" href="/dev/outbox" target="_blank">dev inbox</a>.</p>}
    </div>
  )
}
