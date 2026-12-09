import { BadgeCheck, FileText, MessageCircle, Store } from 'lucide-react'
import { PLATFORM_NAME } from '@/lib/shared/brand'

export function Logo({ dark = false }: { dark?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <span className="grid size-8 place-items-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-md shadow-indigo-500/30">
        <Store className="size-4" strokeWidth={2.4} />
      </span>
      <span className={dark ? 'text-[15px] font-semibold tracking-tight text-white' : 'text-[15px] font-semibold tracking-tight text-zinc-900'}>{PLATFORM_NAME}</span>
    </span>
  )
}

export function AuthShell({ children }: { children: React.ReactNode }) {
  const points = [
    { icon: <Store className="size-4" />, title: 'Your own store link', text: 'Customers open your catalog on your domain and order any time.' },
    { icon: <FileText className="size-4" />, title: 'GST bills in one tap', text: 'Every order makes a proper bill with your company name and GSTIN.' },
    { icon: <MessageCircle className="size-4" />, title: 'Straight to WhatsApp', text: 'Bills reach your verified sales managers the moment an order is placed.' },
  ]
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.05fr_1fr]">
      <aside className="relative hidden overflow-hidden bg-zinc-950 p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="pointer-events-none absolute -left-24 -top-24 size-[480px] rounded-full bg-indigo-600/30 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-32 right-0 size-[420px] rounded-full bg-violet-600/20 blur-3xl" />
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(rgba(255,255,255,0.06)_1px,transparent_1px)] [background-size:22px_22px]" />
        <div className="relative"><Logo dark /></div>
        <div className="relative max-w-md">
          <h2 className="text-3xl font-semibold leading-tight tracking-tight">Run your wholesale store,<br />bills and dues in one place.</h2>
          <ul className="mt-10 space-y-6">
            {points.map((p) => (
              <li key={p.title} className="flex gap-4">
                <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-white/10 text-indigo-200 ring-1 ring-white/10">{p.icon}</span>
                <span>
                  <span className="block text-sm font-semibold">{p.title}</span>
                  <span className="mt-0.5 block text-sm text-zinc-400">{p.text}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
        <p className="relative flex items-center gap-2 text-xs text-zinc-500"><BadgeCheck className="size-4" /> Two-step login · sessions you can end any time</p>
      </aside>
      <main className="flex flex-col justify-center px-5 py-10 sm:px-10">
        <div className="mx-auto w-full max-w-[400px]">
          <div className="mb-10 lg:hidden"><Logo /></div>
          {children}
        </div>
      </main>
    </div>
  )
}
