'use client'

import { LogOut } from 'lucide-react'
import { api } from '@/lib/client/api'

export function LogoutButton() {
  return (
    <button onClick={async () => { await api('/api/store/auth/logout', { body: {} }).catch(() => undefined); window.location.assign('/') }}
      className="inline-flex items-center gap-2 rounded-st border border-st-border px-3 py-2 text-sm text-st-muted hover:text-st-text"><LogOut className="size-4" /> Log out</button>
  )
}
