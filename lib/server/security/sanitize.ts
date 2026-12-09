import 'server-only'

// Product descriptions are small rich text. Allow-list cleaner (plans/04 §6): only these tags,
// no attributes except a safe href on links. Everything else is escaped as text.

const ALLOWED = new Set(['p', 'b', 'strong', 'i', 'em', 'u', 'ul', 'ol', 'li', 'h3', 'h4', 'br', 'a'])
const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export function sanitizeDescription(html: string): string {
  const out: string[] = []
  const stack: string[] = []
  const re = /<\/?([a-zA-Z0-9]+)([^>]*)>|([^<]+)|(<)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(html))) {
    if (m[3] !== undefined) { out.push(escape(decode(m[3]))); continue }
    if (m[4] !== undefined) { out.push('&lt;'); continue }
    const tag = m[1].toLowerCase()
    const closing = m[0].startsWith('</')
    if (!ALLOWED.has(tag)) continue
    if (closing) {
      const idx = stack.lastIndexOf(tag)
      if (idx === -1) continue
      while (stack.length > idx) out.push(`</${stack.pop()}>`)
      continue
    }
    if (tag === 'br') { out.push('<br>'); continue }
    if (tag === 'a') {
      const href = /href\s*=\s*("([^"]*)"|'([^']*)')/i.exec(m[2])
      const url = (href?.[2] ?? href?.[3] ?? '').trim()
      if (!/^https?:\/\//i.test(url)) continue
      out.push(`<a href="${escape(url)}" rel="noopener nofollow ugc" target="_blank">`)
    } else out.push(`<${tag}>`)
    stack.push(tag)
  }
  while (stack.length) out.push(`</${stack.pop()}>`)
  return out.join('').slice(0, 20000)
}

function decode(s: string) {
  return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
}

/** Plain text → safe paragraphs (used when the editor sends plain text). */
export function textToHtml(text: string): string {
  return text.split(/\n{2,}/).map((p) => `<p>${escape(p).replace(/\n/g, '<br>')}</p>`).join('')
}
