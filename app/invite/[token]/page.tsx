import type { Metadata } from 'next'
import { LinkIcon } from 'lucide-react'
import { getDb } from '@/lib/server/db'
import { isDev } from '@/lib/server/env'
import { getInvite } from '@/lib/server/repos/users'
import { maskEmail, maskMobile } from '@/lib/shared/text'
import { AuthShell } from '@/components/panel/AuthShell'
import { EmptyState } from '@/components/ui/Card'
import { InviteFlow } from './InviteFlow'

export const metadata: Metadata = { title: 'Accept invite', referrer: 'no-referrer' }

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const invite = /^[A-Za-z0-9_-]{20,100}$/.test(token) ? await getInvite(await getDb(), token) : null
  return (
    <AuthShell>
      {!invite ? (
        <EmptyState icon={<LinkIcon className="size-5" />} title="This invite link has expired" description="Invite links work for 72 hours and only once. Ask the platform team to send a new one." />
      ) : (
        <InviteFlow token={token} name={invite.name} company={invite.company_name} mobile={maskMobile(invite.mobile)} email={maskEmail(invite.email)}
          mobileDone={!!invite.mobile_verified_at} emailDone={!!invite.email_verified_at} dev={isDev} />
      )}
    </AuthShell>
  )
}
