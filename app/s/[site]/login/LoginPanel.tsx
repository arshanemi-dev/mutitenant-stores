'use client'

import { OtpLogin } from '@/components/store/OtpLogin'

export function LoginPanel({ next }: { next: string }) {
  return <OtpLogin onDone={() => window.location.assign(next)} />
}
