import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { PageHeader } from '@/components/ui/Card'
import { AdminForm } from '../AdminForm'

export const metadata = { title: 'New admin' }

export default function NewAdminPage() {
  return (
    <>
      <PageHeader back={<Link href="/master/admins" className="inline-flex items-center gap-1 text-sm text-zinc-500 hover:text-zinc-900"><ArrowLeft className="size-4" /> Admins</Link>}
        title="New admin" description="They get an invite link on WhatsApp and email, verify both, then set a password." />
      <AdminForm />
    </>
  )
}
