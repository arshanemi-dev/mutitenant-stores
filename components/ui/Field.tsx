import { cn } from '@/lib/shared/cn'

// Label + control + hint/error, with the right aria wiring.
export function Field({ label, hint, error, required, htmlFor, className, children, aside }: {
  label?: React.ReactNode; hint?: React.ReactNode; error?: string; required?: boolean; htmlFor?: string; className?: string; children: React.ReactNode; aside?: React.ReactNode
}) {
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      {label && (
        <div className="flex items-center justify-between gap-2">
          <label htmlFor={htmlFor} className="text-[13px] font-medium text-zinc-700">
            {label}
            {required && <span className="ml-0.5 text-rose-500">*</span>}
          </label>
          {aside}
        </div>
      )}
      {children}
      {error ? (
        <p className="text-xs font-medium text-rose-600" role="alert">{error}</p>
      ) : hint ? (
        <p className="text-xs text-zinc-500">{hint}</p>
      ) : null}
    </div>
  )
}

export const inputClass = (error?: string | boolean, extra?: string) => cn(
  'h-10 w-full rounded-lg border bg-white px-3 text-sm text-zinc-900 shadow-xs outline-none transition placeholder:text-zinc-400',
  'focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10 disabled:bg-zinc-50 disabled:text-zinc-500',
  error ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-500/10' : 'border-zinc-200 hover:border-zinc-300',
  extra,
)

type InputProps = React.InputHTMLAttributes<HTMLInputElement> & { label?: React.ReactNode; hint?: React.ReactNode; error?: string; prefix?: React.ReactNode; suffix?: React.ReactNode; fieldClassName?: string }

export function Input({ label, hint, error, prefix, suffix, id, className, fieldClassName, required, ...rest }: InputProps) {
  const inputId = id ?? (typeof label === 'string' ? `f-${label.toLowerCase().replace(/\W+/g, '-')}` : undefined)
  const control = prefix || suffix ? (
    <div className="relative flex items-center">
      {prefix && <span className="pointer-events-none absolute left-3 text-sm text-zinc-500">{prefix}</span>}
      <input id={inputId} aria-invalid={!!error || undefined} required={required} className={inputClass(error, cn(prefix ? 'pl-8' : '', suffix ? 'pr-12' : '', className))} {...rest} />
      {suffix && <span className="absolute right-3 text-xs text-zinc-500">{suffix}</span>}
    </div>
  ) : (
    <input id={inputId} aria-invalid={!!error || undefined} required={required} className={inputClass(error, className)} {...rest} />
  )
  if (!label && !hint && !error) return control
  return <Field label={label} hint={hint} error={error} htmlFor={inputId} required={required} className={fieldClassName}>{control}</Field>
}

export function Textarea({ label, hint, error, id, className, rows = 4, required, fieldClassName, ...rest }: React.TextareaHTMLAttributes<HTMLTextAreaElement> & { label?: string; hint?: React.ReactNode; error?: string; fieldClassName?: string }) {
  const inputId = id ?? (label ? `f-${label.toLowerCase().replace(/\W+/g, '-')}` : undefined)
  const el = <textarea id={inputId} rows={rows} aria-invalid={!!error || undefined} required={required} className={inputClass(error, cn('h-auto py-2.5 leading-relaxed', className))} {...rest} />
  if (!label) return el
  return <Field label={label} hint={hint} error={error} htmlFor={inputId} required={required} className={fieldClassName}>{el}</Field>
}

export function Select({ label, hint, error, id, className, children, required, fieldClassName, ...rest }: React.SelectHTMLAttributes<HTMLSelectElement> & { label?: string; hint?: React.ReactNode; error?: string; fieldClassName?: string }) {
  const inputId = id ?? (label ? `f-${label.toLowerCase().replace(/\W+/g, '-')}` : undefined)
  const el = (
    <select id={inputId} aria-invalid={!!error || undefined} required={required} className={inputClass(error, cn('appearance-none bg-[url("data:image/svg+xml;utf8,<svg xmlns=%27http://www.w3.org/2000/svg%27 width=%2716%27 height=%2716%27 fill=%27none%27 stroke=%27%2371717a%27 stroke-width=%272%27><path d=%27M4 6l4 4 4-4%27/></svg>")] bg-[right_0.6rem_center] bg-no-repeat pr-9', className))} {...rest}>
      {children}
    </select>
  )
  if (!label) return el
  return <Field label={label} hint={hint} error={error} htmlFor={inputId} required={required} className={fieldClassName}>{el}</Field>
}
