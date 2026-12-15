import { notFound } from 'next/navigation'
import { getStorefront } from '@/lib/server/repos/stores'
import { LegalPage } from '@/components/store/LegalPage'

export const metadata = { title: 'Terms & Conditions' }

export default async function Page({ params }: { params: Promise<{ site: string }> }) {
  const sf = await getStorefront(decodeURIComponent((await params).site))
  if (!sf) notFound()
  return <LegalPage sf={sf} kind="terms" />
}
