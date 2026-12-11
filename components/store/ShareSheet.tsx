'use client'

import { useState } from 'react'
import { Check, Copy, MessageCircle, Share2 } from 'lucide-react'
import { StoreDialog } from './StoreDialog'

const waLink = (to: string | null | undefined, text: string) => `https://wa.me/${to ? to.replace(/\D/g, '') : ''}?text=${encodeURIComponent(text)}`

/** Share a link: straight to one WhatsApp number, to any chat, the phone's share menu, or copy. */
export function ShareSheet({ open, onClose, url, text, whatsappTo, whatsappLabel }: {
  open: boolean; onClose: () => void; url: string; text: string; whatsappTo?: string | null; whatsappLabel?: string
}) {
  const [copied, setCopied] = useState(false)
  const full = `${text}\n${url}`
  const canNative = typeof navigator !== 'undefined' && typeof navigator.share === 'function'
  const btn = 'flex w-full items-center gap-3 rounded-st border border-st-border bg-st-bg px-4 py-3.5 text-left font-medium transition hover:border-st-primary'
  return (
    <StoreDialog open={open} onClose={onClose} title="Share">
      <div className="space-y-2.5">
        {whatsappTo && (
          <a href={waLink(whatsappTo, full)} target="_blank" rel="noopener" className={`${btn} border-transparent bg-[#25D366] text-white hover:brightness-95`}>
            <MessageCircle className="size-5" /> <span className="flex-1">{whatsappLabel ?? 'Send on WhatsApp'}</span>
          </a>
        )}
        <a href={waLink(null, full)} target="_blank" rel="noopener" className={btn}><MessageCircle className="size-5 text-[#25D366]" /> <span className="flex-1">WhatsApp — pick a chat</span></a>
        {canNative && <button className={btn} onClick={() => navigator.share({ title: text, text, url }).catch(() => undefined)}><Share2 className="size-5 text-st-primary" /> <span className="flex-1">More apps…</span></button>}
        <button className={btn} onClick={async () => { await navigator.clipboard.writeText(url).catch(() => undefined); setCopied(true); setTimeout(() => setCopied(false), 2000) }}>
          {copied ? <Check className="size-5 text-emerald-500" /> : <Copy className="size-5 text-st-primary" />} <span className="flex-1">{copied ? 'Link copied' : 'Copy link'}</span>
        </button>
        <p className="break-all rounded-st bg-st-surface px-3 py-2 text-xs text-st-muted">{url}</p>
      </div>
    </StoreDialog>
  )
}
