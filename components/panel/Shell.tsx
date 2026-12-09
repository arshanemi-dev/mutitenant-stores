import { ToastProvider } from '@/components/ui/Toast'
import { Sidebar, type NavGroup } from './Sidebar'
import { UserMenu } from './UserMenu'

// Panel layout: sidebar (drawer on phones) + top bar + page.
export function Shell({ nav, user, switcher, banner, children, footerLink }: {
  nav: NavGroup[]; user: { name: string; email: string; role: string }; switcher?: React.ReactNode; banner?: React.ReactNode
  children: React.ReactNode; footerLink?: React.ReactNode
}) {
  return (
    <ToastProvider>
      <div className="min-h-dvh lg:pl-64">
        <Sidebar nav={nav} switcher={switcher} footer={footerLink} />
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-zinc-200/70 bg-white/80 px-4 backdrop-blur-md sm:px-6 lg:px-8">
          <div className="w-9 lg:hidden" />
          <div className="flex-1" />
          <UserMenu user={user} />
        </header>
        {banner}
        <main className="mx-auto w-full max-w-[1400px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">{children}</main>
      </div>
    </ToastProvider>
  )
}
