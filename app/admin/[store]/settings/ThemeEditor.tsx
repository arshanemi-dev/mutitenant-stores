'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { AArrowDown, AArrowUp, Check, LayoutGrid, Minus, Moon, Plus, Rows3, ShoppingCart, Sun } from 'lucide-react'
import { api, errorText } from '@/lib/client/api'
import { cn } from '@/lib/shared/cn'
import { FONT_LIST, FONT_SCALE_STEPS, LAYOUTS, THEME_PRESETS, contrastRatio, themeCssVars, type StoreTheme } from '@/lib/shared/theme'
import { initials } from '@/lib/shared/text'
import { Button } from '@/components/ui/Button'
import { Card, CardBody, CardHeader } from '@/components/ui/Card'
import { useToast } from '@/components/ui/Toast'

export function ThemeEditor({ storeSlug, theme: initial, storeName, logoUrl, saveUrl }: { storeSlug: string; theme: StoreTheme; storeName: string; logoUrl?: string; saveUrl?: string }) {
  const router = useRouter()
  const toast = useToast()
  const [t, setT] = useState<StoreTheme>(initial)
  const [busy, setBusy] = useState(false)
  const dirty = JSON.stringify(t) !== JSON.stringify(initial)
  const set = <K extends keyof StoreTheme>(k: K, v: StoreTheme[K]) => setT((x) => ({ ...x, [k]: v, preset: k === 'preset' ? (v as string) : 'custom' }))
  const stepIndex = FONT_SCALE_STEPS.indexOf(t.fontScale as (typeof FONT_SCALE_STEPS)[number])
  const bump = (d: number) => set('fontScale', FONT_SCALE_STEPS[Math.max(0, Math.min(FONT_SCALE_STEPS.length - 1, stepIndex + d))])
  const weak = contrastRatio(t.primary, t.mode === 'dark' ? '#0B0C10' : '#FFFFFF') < 3

  async function save() {
    setBusy(true)
    try { await api(saveUrl ?? `/api/admin/${storeSlug}/settings`, { method: 'PATCH', body: { section: 'theme', data: t } }); toast.success('Theme saved', 'The store uses it right away.'); router.refresh() }
    catch (e) { toast.error('Could not save', errorText(e)) } finally { setBusy(false) }
  }

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div className="space-y-6">
        <Card>
          <CardHeader title="Store layout" description="How customers see and order your products." />
          <CardBody className="grid gap-3 sm:grid-cols-2">
            {LAYOUTS.map((l) => {
              const on = t.layout === l.key
              return (
                <button key={l.key} type="button" role="radio" aria-checked={on} onClick={() => setT((x) => ({ ...x, layout: l.key }))}
                  className={cn('flex gap-3 rounded-xl border p-4 text-left transition', on ? 'border-indigo-500 bg-indigo-50/50 ring-4 ring-indigo-500/10' : 'border-zinc-200 hover:border-zinc-300')}>
                  <span className={cn('grid size-10 shrink-0 place-items-center rounded-lg', on ? 'bg-indigo-600 text-white' : 'bg-zinc-100 text-zinc-500')}>{l.key === 'classic' ? <LayoutGrid className="size-5" /> : <Rows3 className="size-5" />}</span>
                  <span><span className="flex items-center gap-2 text-sm font-semibold text-zinc-900">{l.name}{on && <Check className="size-4 text-indigo-600" />}</span><span className="mt-0.5 block text-xs text-zinc-500">{l.text}</span></span>
                </button>
              )
            })}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Start from a colour set" />
          <CardBody className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {THEME_PRESETS.map((p) => {
              const on = t.preset === p.key
              return (
                <button key={p.key} type="button" onClick={() => setT((x) => ({ ...x, ...p.theme, preset: p.key }))}
                  className={cn('group rounded-xl border p-2.5 text-left transition', on ? 'border-indigo-500 ring-4 ring-indigo-500/10' : 'border-zinc-200 hover:border-zinc-300')}>
                  <div className={cn('flex h-12 items-end gap-1 rounded-lg p-2', p.theme.mode === 'dark' ? 'bg-zinc-900' : 'bg-zinc-50')}>
                    <span className="h-full w-1/2 rounded-md" style={{ background: p.theme.primary }} />
                    <span className="h-2/3 w-1/4 rounded-md" style={{ background: p.theme.accent }} />
                  </div>
                  <p className="mt-2 flex items-center justify-between text-xs font-semibold text-zinc-800">{p.label}{on && <Check className="size-3.5 text-indigo-600" />}</p>
                </button>
              )
            })}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Colours" />
          <CardBody className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <ColorField label="Main colour" value={t.primary} onChange={(v) => set('primary', v)} />
              <ColorField label="Accent" value={t.accent} onChange={(v) => set('accent', v)} />
            </div>
            {weak && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">This colour is hard to read on the background, so the store darkens it a little for buttons and links.</p>}
            <div className="flex rounded-xl bg-zinc-100 p-1 text-sm font-medium">
              {(['light', 'dark'] as const).map((m) => (
                <button key={m} type="button" onClick={() => set('mode', m)} className={cn('flex flex-1 items-center justify-center gap-2 rounded-lg py-2 transition', t.mode === m ? 'bg-white shadow-sm' : 'text-zinc-500')}>
                  {m === 'light' ? <Sun className="size-4" /> : <Moon className="size-4" />} {m === 'light' ? 'Light' : 'Dark'}
                </button>
              ))}
            </div>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Fonts and size" />
          <CardBody className="space-y-5">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Font">
              {FONT_LIST.map((f) => (
                <button key={f.key} type="button" role="radio" aria-checked={t.font === f.key} onClick={() => set('font', f.key)}
                  className={cn('rounded-xl border px-3 py-2.5 text-left transition', t.font === f.key ? 'border-indigo-500 bg-indigo-50/50 ring-4 ring-indigo-500/10' : 'border-zinc-200 hover:border-zinc-300')}>
                  <span className="block text-lg leading-tight" style={{ fontFamily: `var(--font-${f.key})` }}>Aa Kurti ₹450</span>
                  <span className="mt-0.5 block text-[11px] text-zinc-500">{f.label}</span>
                </button>
              ))}
            </div>
            <div className="flex items-center justify-between gap-4 rounded-xl border border-zinc-200 px-4 py-3">
              <div><p className="text-sm font-medium text-zinc-800">Text size</p><p className="text-xs text-zinc-500">{Math.round(t.fontScale * 100)}% of normal</p></div>
              <div className="flex items-center gap-2">
                <Button size="sm" variant="outline" onClick={() => bump(-1)} disabled={stepIndex <= 0} aria-label="Smaller text" icon={<AArrowDown className="size-4" />}>A−</Button>
                <div className="flex gap-1" aria-hidden>{FONT_SCALE_STEPS.map((s, i) => <span key={s} className={cn('h-1.5 w-3 rounded-full', i <= stepIndex ? 'bg-indigo-500' : 'bg-zinc-200')} />)}</div>
                <Button size="sm" variant="outline" onClick={() => bump(1)} disabled={stepIndex >= FONT_SCALE_STEPS.length - 1} aria-label="Bigger text" icon={<AArrowUp className="size-4" />}>A+</Button>
              </div>
            </div>
            <div>
              <p className="mb-2 text-sm font-medium text-zinc-800">Corners</p>
              <div className="flex rounded-xl bg-zinc-100 p-1 text-sm font-medium">
                {(['sharp', 'soft', 'round'] as const).map((r) => (
                  <button key={r} type="button" onClick={() => set('radius', r)} className={cn('flex-1 rounded-lg py-2 capitalize transition', t.radius === r ? 'bg-white shadow-sm' : 'text-zinc-500')}>{r}</button>
                ))}
              </div>
            </div>
          </CardBody>
        </Card>
      </div>
      <div className="xl:sticky xl:top-20 xl:h-fit">
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-zinc-100 px-5 py-3">
            <p className="text-sm font-semibold">Live preview</p>
            <Button loading={busy} disabled={!dirty} onClick={save}>Save theme</Button>
          </div>
          <Preview theme={t} name={storeName} logo={logoUrl} />
        </Card>
      </div>
    </div>
  )
}

function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const [text, setText] = useState(value)
  return (
    <label className="block">
      <span className="text-[13px] font-medium text-zinc-700">{label}</span>
      <span className="mt-1.5 flex h-10 items-center gap-2 rounded-lg border border-zinc-200 px-2 shadow-xs focus-within:border-indigo-500">
        <span className="relative size-7 shrink-0 overflow-hidden rounded-md ring-1 ring-black/10" style={{ background: value }}>
          <input type="color" value={value} onChange={(e) => { onChange(e.target.value.toUpperCase()); setText(e.target.value.toUpperCase()) }} className="absolute inset-0 cursor-pointer opacity-0" aria-label={label} />
        </span>
        <input value={text} onChange={(e) => { const v = e.target.value.toUpperCase(); setText(v); if (/^#[0-9A-F]{6}$/.test(v)) onChange(v) }} className="w-full bg-transparent font-mono text-sm uppercase outline-none" maxLength={7} />
      </span>
    </label>
  )
}

/** A small copy of the storefront, drawn with the same CSS variables the store uses. */
function Preview({ theme, name, logo }: { theme: StoreTheme; name: string; logo?: string }) {
  const vars = themeCssVars(theme) as React.CSSProperties
  const items = [['Cotton Kurti', '₹450', '#3F51B5'], ['Linen Shirt', '₹699', '#7FB3D5'], ['Silk Saree', '₹2,499', '#9B111E']]
  return (
    <div style={{ ...vars, fontSize: `${16 * theme.fontScale}px`, fontFamily: 'var(--st-font)' }} className="bg-[var(--st-bg)] text-[var(--st-text)]">
      <div className="flex items-center justify-between border-b border-[var(--st-border)] bg-[var(--st-surface)] px-5 py-3">
        <span className="flex items-center gap-2">
          {logo ? <img src={logo} alt="" className="size-[1.9em] rounded-[var(--st-radius-sm)] object-contain" /> : <span className="grid size-[1.9em] place-items-center rounded-[var(--st-radius-sm)] bg-[var(--st-primary)] text-[0.7em] font-bold text-[var(--st-on-primary)]">{initials(name)}</span>}
          <span className="text-[0.95em] font-semibold">{name}</span>
        </span>
        <span className="flex items-center gap-1.5 rounded-[var(--st-radius-sm)] border border-[var(--st-border)] px-2.5 py-1 text-[0.75em]"><ShoppingCart className="size-[1.1em]" /> Cart</span>
      </div>
      <div className="p-5">
        <div className="rounded-[var(--st-radius-lg)] bg-[var(--st-primary)] p-5 text-[var(--st-on-primary)]">
          <p className="text-[0.7em] font-semibold uppercase tracking-wider opacity-80">New arrivals</p>
          <p className="mt-1 text-[1.35em] font-bold leading-tight">Festive collection is here</p>
          <span className="mt-3 inline-block rounded-[var(--st-radius-sm)] bg-[var(--st-accent)] px-3 py-1.5 text-[0.8em] font-semibold text-[var(--st-on-accent)]">Shop now</span>
        </div>
        {theme.layout === 'quick' ? (
          <div className="mt-4 grid grid-cols-2 gap-3">
            {items.slice(0, 2).map(([title, price, c]) => (
              <div key={title} className="overflow-hidden rounded-[var(--st-radius-lg)] border border-[var(--st-border)] bg-[var(--st-card)]">
                <div className="aspect-[4/3]" style={{ background: `linear-gradient(160deg, ${c}33, ${c})` }} />
                <div className="space-y-2 p-3">
                  <div className="flex gap-1.5">{['#3F51B5', '#9B111E', '#C9971C'].map((h) => <span key={h} className="size-[1.1em] rounded-full ring-1 ring-black/10" style={{ background: h }} />)}</div>
                  <div className="flex gap-1">{['S', 'M', 'L', 'XL'].map((z, i) => <span key={z} className={`rounded-[var(--st-radius-sm)] border px-1.5 py-0.5 text-[0.65em] ${i === 1 ? 'border-[var(--st-primary)] bg-[var(--st-primary)] text-[var(--st-on-primary)]' : 'border-[var(--st-border)]'}`}>{z}</span>)}</div>
                  <p className="text-[0.95em] font-bold">{price}</p>
                  <p className="truncate text-[0.8em] font-medium">{title}</p>
                  <p className="text-[0.7em] text-[var(--st-muted)]">Soft cotton with a block print, colour-fast… <span className="text-[var(--st-primary)]">More details</span></p>
                  {title === 'Cotton Kurti'
                    ? <span className="flex items-center justify-between rounded-[var(--st-radius-sm)] bg-[var(--st-primary)] px-2 py-1 text-[0.75em] font-semibold text-[var(--st-on-primary)]"><Minus className="size-[1em]" /> 2 in cart <Plus className="size-[1em]" /></span>
                    : <span className="block rounded-[var(--st-radius-sm)] border border-[var(--st-primary)] py-1 text-center text-[0.75em] font-semibold text-[var(--st-primary)]">Add to cart</span>}
                </div>
              </div>
            ))}
          </div>
        ) : (
        <div className="mt-4 grid grid-cols-3 gap-3">
          {items.map(([title, price, c]) => (
            <div key={title} className="overflow-hidden rounded-[var(--st-radius-lg)] border border-[var(--st-border)] bg-[var(--st-card)]">
              <div className="aspect-[4/5]" style={{ background: `linear-gradient(160deg, ${c}33, ${c})` }} />
              <div className="p-2.5">
                <p className="truncate text-[0.8em] font-medium">{title}</p>
                <p className="text-[0.85em] font-bold">{price}</p>
                <span className="mt-2 block rounded-[var(--st-radius-sm)] bg-[var(--st-primary)] py-1 text-center text-[0.7em] font-semibold text-[var(--st-on-primary)]">Add</span>
              </div>
            </div>
          ))}
        </div>
        )}
        <p className="mt-4 text-[0.8em] text-[var(--st-muted)]">Prices are before GST. Your bill comes on WhatsApp.</p>
      </div>
    </div>
  )
}
