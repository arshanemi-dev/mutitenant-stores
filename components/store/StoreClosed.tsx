import { Store } from 'lucide-react'

export function StoreClosed({ name, status }: { name: string; status: string }) {
  const text = status === 'draft' ? 'This store is getting ready. Please check back soon.' : 'This store is not taking orders right now. Please contact the seller.'
  return (
    <div className="mx-auto flex max-w-md flex-col items-center px-6 py-24 text-center">
      <span className="grid size-14 place-items-center rounded-st-lg bg-st-primary/10 text-st-primary"><Store className="size-7" /></span>
      <h1 className="mt-5 text-2xl font-bold">{name}</h1>
      <p className="mt-2 text-st-muted">{text}</p>
    </div>
  )
}
