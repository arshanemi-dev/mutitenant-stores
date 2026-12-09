import type { Metadata, Viewport } from 'next'
import { fontVariables } from './fonts'
import { PLATFORM_NAME } from '@/lib/shared/brand'
import './globals.css'

export const metadata: Metadata = {
  title: { default: PLATFORM_NAME, template: `%s · ${PLATFORM_NAME}` },
  description: 'Wholesale stores with GST bills on WhatsApp.',
  robots: { index: false, follow: false },
}

export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#ffffff' }

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-IN" className={fontVariables} suppressHydrationWarning>
      <body className="min-h-dvh font-sans">{children}</body>
    </html>
  )
}
