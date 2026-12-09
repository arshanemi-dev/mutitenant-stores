import 'server-only'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { jsPDF } from 'jspdf'
import { autoTable } from 'jspdf-autotable'
import QRCode from 'qrcode'
import type { Queryable } from '../db'
import { getOrder } from '../repos/orders'
import { readMedia } from '../storage'
import { amountInWords } from '@/lib/shared/amountInWords'
import { formatINR } from '@/lib/shared/money'
import { stateName } from '@/lib/shared/gstin'
import { formatDate } from '@/lib/shared/text'

// Bills are rebuilt from the order snapshot every time (never stored), so they never change
// when prices or company details change later (plans/10-bills-and-whatsapp.md).

let fonts: { regular: string; bold: string } | null = null
function loadFonts() {
  if (!fonts) {
    const dir = path.join(process.cwd(), 'assets', 'fonts')
    fonts = {
      regular: readFileSync(path.join(dir, 'NotoSans-Regular.ttf')).toString('base64'),
      bold: readFileSync(path.join(dir, 'NotoSans-Bold.ttf')).toString('base64'),
    }
  }
  return fonts
}

type Addr = { address1: string; address2?: string; city: string; stateCode: string; pincode: string }
const addrLines = (a: Addr) => [a.address1, a.address2, `${a.city} - ${a.pincode}`, `${stateName(a.stateCode) ?? ''} (${a.stateCode})`].filter(Boolean) as string[]
const rs = (p: number) => formatINR(p)

export type BillData = NonNullable<Awaited<ReturnType<typeof loadBill>>>

export async function loadBill(q: Queryable, storeId: string, orderId: string) {
  const o = await getOrder(q, storeId, orderId)
  if (!o || !o.invoice) return null
  return o
}

export async function buildBillPdf(bill: BillData): Promise<Buffer> {
  const { order, items, invoice } = bill
  const seller = order.seller_snapshot
  const buyer = order.buyer_snapshot
  const f = loadFonts()
  const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true })
  doc.addFileToVFS('NotoSans-Regular.ttf', f.regular)
  doc.addFont('NotoSans-Regular.ttf', 'Noto', 'normal')
  doc.addFileToVFS('NotoSans-Bold.ttf', f.bold)
  doc.addFont('NotoSans-Bold.ttf', 'Noto', 'bold')
  doc.setFont('Noto', 'normal')
  doc.setProperties({ title: `${invoice.title} ${invoice.invoice_no}`, author: seller.companyName, creator: seller.storeName })

  const W = 210, M = 12
  const ink = [17, 24, 39] as const, muted = [100, 116, 139] as const, line = [226, 232, 240] as const
  const text = (s: string | string[], x: number, y: number, o: { size?: number; bold?: boolean; color?: readonly number[]; align?: 'left' | 'right' | 'center'; maxWidth?: number } = {}) => {
    doc.setFont('Noto', o.bold ? 'bold' : 'normal')
    doc.setFontSize(o.size ?? 9)
    doc.setTextColor(...((o.color ?? ink) as [number, number, number]))
    doc.text(s, x, y, { align: o.align ?? 'left', maxWidth: o.maxWidth })
  }

  // ── Header: seller on the left, bill title + number on the right ──
  let y = 16
  let x = M
  if (seller.logoUrl) {
    const png = await readMedia(seller.logoUrl, 'png').catch(() => null)
    if (png) { doc.addImage(png, 'PNG', M, y - 4, 16, 16); x = M + 20 }
  }
  text(seller.companyName, x, y, { size: 14, bold: true, maxWidth: 110 })
  const sellerLines = [
    ...addrLines(seller),
    [seller.mobile && `Ph: ${seller.mobile}`, seller.email].filter(Boolean).join('  ·  '),
  ].filter(Boolean)
  text(sellerLines, x, y + 5.5, { size: 8.5, color: muted, maxWidth: 110 })
  if (seller.gstin) text(`GSTIN: ${seller.gstin}`, x, y + 5.5 + sellerLines.length * 3.9, { size: 8.5, bold: true })

  text(invoice.title.toUpperCase(), W - M, y, { size: 15, bold: true, align: 'right' })
  const meta: Array<[string, string]> = [
    ['Bill no.', invoice.invoice_no],
    ['Date', formatDate(order.placed_at)],
    ['Place of supply', `${stateName(order.place_of_supply) ?? ''} (${order.place_of_supply})`],
  ]
  meta.forEach(([k, v], i) => {
    text(k, W - M - 48, y + 7 + i * 4.6, { size: 8.5, color: muted })
    text(v, W - M, y + 7 + i * 4.6, { size: 8.5, bold: true, align: 'right' })
  })
  y = Math.max(y + 5.5 + sellerLines.length * 3.9 + 6, y + 24)
  doc.setDrawColor(...line); doc.setLineWidth(0.3); doc.line(M, y, W - M, y)

  // ── Bill to / Ship to ──
  y += 6
  const colW = (W - 2 * M - 6) / 2
  const party = (title: string, lines: string[], px: number) => {
    text(title, px, y, { size: 7.5, bold: true, color: muted })
    text(lines, px, y + 4.6, { size: 8.5, maxWidth: colW })
    return lines.length
  }
  const billTo = [buyer.companyName, buyer.contactName, ...addrLines(buyer.billing), buyer.gstin ? `GSTIN: ${buyer.gstin}` : '',
    [buyer.mobile, buyer.email].filter(Boolean).join('  ·  ')].filter(Boolean)
  const shipTo = buyer.sameAsBilling ? ['Same as billing address'] : [buyer.companyName, ...addrLines(buyer.shipping)]
  const n = Math.max(party('BILL TO', billTo, M), party('SHIP TO', shipTo, M + colW + 6))
  y += 4.6 + n * 3.9 + 4

  // ── Items ──
  const igst = Number(order.igst_paise) > 0
  autoTable(doc, {
    startY: y,
    margin: { left: M, right: M },
    head: [['#', 'Item', 'HSN', 'Qty', 'Rate', 'Taxable', 'GST', 'Amount']],
    body: items.map((it: any, i: number) => [
      String(i + 1),
      `${it.title}${it.variant_label ? `\n${it.variant_label}` : ''}\nSKU: ${it.sku}`,
      it.hsn ?? '—',
      `${it.qty} ${it.unit}`,
      rs(Number(it.unit_price_paise)),
      rs(Number(it.taxable_paise)),
      `${Number(it.gst_rate)}%`,
      rs(Number(it.total_paise)),
    ]),
    theme: 'plain',
    styles: { font: 'Noto', fontSize: 8, cellPadding: { top: 2, bottom: 2, left: 1.6, right: 1.6 }, textColor: [17, 24, 39], lineColor: [226, 232, 240] },
    headStyles: { fontStyle: 'bold', fillColor: [241, 245, 249], textColor: [71, 85, 105], fontSize: 7.5 },
    columnStyles: {
      0: { cellWidth: 7, halign: 'center' }, 1: { cellWidth: 'auto' }, 2: { cellWidth: 16 }, 3: { cellWidth: 16, halign: 'right' },
      4: { cellWidth: 22, halign: 'right' }, 5: { cellWidth: 24, halign: 'right' }, 6: { cellWidth: 12, halign: 'right' }, 7: { cellWidth: 25, halign: 'right', fontStyle: 'bold' },
    },
    didParseCell: (d) => { if (d.section === 'body') d.cell.styles.lineWidth = { bottom: 0.2 } },
  })
  y = ((doc as any).lastAutoTable?.finalY ?? y) + 6
  if (y > 230) { doc.addPage(); y = 18 }

  // ── Totals (right) ──
  const tx = W - M - 70
  const rows: Array<[string, string, boolean?]> = [['Taxable value', rs(Number(order.subtotal_paise))]]
  if (seller.gstCharged) {
    if (igst) rows.push(['IGST', rs(Number(order.igst_paise))])
    else rows.push(['CGST', rs(Number(order.cgst_paise))], ['SGST', rs(Number(order.sgst_paise))])
  }
  if (Number(order.round_off_paise) !== 0) rows.push(['Round off', `${Number(order.round_off_paise) > 0 ? '+' : '−'}${rs(Math.abs(Number(order.round_off_paise)))}`])
  rows.forEach(([k, v], i) => {
    text(k, tx, y + i * 5, { size: 8.5, color: muted })
    text(v, W - M, y + i * 5, { size: 8.5, align: 'right' })
  })
  let ty = y + rows.length * 5 + 1
  doc.setFillColor(15, 23, 42); doc.roundedRect(tx - 3, ty - 4, 73, 9, 1.5, 1.5, 'F')
  text('TOTAL', tx, ty + 1.8, { size: 9.5, bold: true, color: [255, 255, 255] })
  text(rs(Number(order.total_paise)), W - M - 1, ty + 1.8, { size: 11, bold: true, color: [255, 255, 255], align: 'right' })
  ty += 10
  if (bill.paidPaise > 0) {
    text('Paid', tx, ty, { size: 8.5, color: muted }); text(rs(bill.paidPaise), W - M, ty, { size: 8.5, align: 'right' })
    text('Balance due', tx, ty + 5, { size: 8.5, bold: true }); text(rs(Math.max(0, Number(order.total_paise) - bill.paidPaise)), W - M, ty + 5, { size: 8.5, bold: true, align: 'right' })
    ty += 10
  }

  // ── Left side: amount in words, bank, UPI QR, terms ──
  const lw = tx - M - 8
  let ly = y
  text('AMOUNT IN WORDS', M, ly, { size: 7.5, bold: true, color: muted })
  const words = doc.splitTextToSize(amountInWords(Number(order.total_paise)), lw)
  text(words, M, ly + 4.4, { size: 8.5 })
  ly += 4.4 + words.length * 3.9 + 3
  const b = seller.bill ?? {}
  const bank = [b.accountName && `A/c name: ${b.accountName}`, b.accountNo && `A/c no: ${b.accountNo}`, b.ifsc && `IFSC: ${b.ifsc}`, b.bankName && `Bank: ${b.bankName}`].filter(Boolean) as string[]
  if (bank.length || b.upiId) {
    text('PAYMENT DETAILS', M, ly, { size: 7.5, bold: true, color: muted })
    const lines = [...bank, b.upiId && `UPI: ${b.upiId}`].filter(Boolean) as string[]
    text(lines, M, ly + 4.4, { size: 8.5, maxWidth: lw - 30 })
    if (b.upiId) {
      const due = Math.max(0, Number(order.total_paise) - bill.paidPaise)
      const upi = `upi://pay?pa=${encodeURIComponent(b.upiId)}&pn=${encodeURIComponent(seller.companyName)}&am=${(due / 100).toFixed(2)}&cu=INR&tn=${encodeURIComponent(invoice.invoice_no)}`
      const qr = await QRCode.toDataURL(upi, { margin: 1, width: 300, errorCorrectionLevel: 'M' })
      doc.addImage(qr, 'PNG', M + lw - 26, ly - 2, 24, 24)
      text('Scan to pay', M + lw - 14, ly + 24.5, { size: 6.5, color: muted, align: 'center' })
    }
    ly += Math.max(4.4 + lines.length * 3.9, 28) + 3
  }
  if (b.paymentNote) { text(doc.splitTextToSize(b.paymentNote, lw), M, ly, { size: 8, color: muted }); ly += 8 }
  if (b.terms) {
    text('TERMS', M, ly, { size: 7.5, bold: true, color: muted })
    const t = doc.splitTextToSize(b.terms, lw)
    text(t, M, ly + 4.4, { size: 7.5, color: muted })
    ly += 4.4 + t.length * 3.4
  }
  if (order.notes) {
    text('ORDER NOTE', M, ly + 3, { size: 7.5, bold: true, color: muted })
    text(doc.splitTextToSize(order.notes, lw), M, ly + 7.4, { size: 8 })
  }

  // ── Signature + footer ──
  const sy = Math.max(ty + 14, 255)
  text(`For ${seller.companyName}`, W - M, sy, { size: 8.5, bold: true, align: 'right' })
  doc.setDrawColor(...line); doc.line(W - M - 50, sy + 14, W - M, sy + 14)
  text('Authorised signatory', W - M, sy + 18, { size: 7.5, color: muted, align: 'right' })
  const pages = doc.getNumberOfPages()
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i)
    text(`This is a computer-generated ${invoice.title.toLowerCase()}. · ${seller.storeName}`, M, 290, { size: 7, color: muted })
    text(`Page ${i} of ${pages}`, W - M, 290, { size: 7, color: muted, align: 'right' })
  }
  return Buffer.from(doc.output('arraybuffer'))
}

export function pdfResponse(pdf: Buffer, filename: string, download = false) {
  return new Response(new Uint8Array(pdf), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename="${filename.replace(/[^\w.-]+/g, '_')}"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}
