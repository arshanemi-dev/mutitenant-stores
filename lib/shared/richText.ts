// Product descriptions are typed as plain text in the editor: blank line = new paragraph,
// "- " at the start of a line = bullet. Stored as simple HTML (cleaned again on the server).

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export function textToHtml(text: string): string {
  return text.trim().split(/\n{2,}/).map((block) => {
    const lines = block.split('\n').map((l) => l.trimEnd())
    if (lines.every((l) => /^[-•*]\s+/.test(l))) return `<ul>${lines.map((l) => `<li>${esc(l.replace(/^[-•*]\s+/, ''))}</li>`).join('')}</ul>`
    return `<p>${lines.map(esc).join('<br>')}</p>`
  }).join('')
}

export function htmlToText(html: string): string {
  return html
    .replace(/<li[^>]*>/gi, '- ').replace(/<\/li>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|ul|ol|h3|h4)>/gi, '\n\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n').trim()
}
