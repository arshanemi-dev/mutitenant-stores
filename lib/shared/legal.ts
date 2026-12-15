// Common Terms & Conditions and Privacy Policy for every wholesale store on the platform.
// Plain words, written for B2B buyers in India. Each store's own details (company, city, contacts,
// GSTIN) are filled in, so the same text fits every seller. Change LEGAL_UPDATED when the text changes.

export const LEGAL_UPDATED = '15 December 2026'

export type LegalCtx = {
  company: string; store: string; city: string; state: string; gstin: string | null
  email: string | null; phone: string | null; platform: string; billTerms?: string | null
}
export type LegalSection = { title: string; body: Array<string | string[]> } // string = paragraph, string[] = bullet list

const contactLine = (c: LegalCtx) => [c.phone && `WhatsApp/phone ${c.phone}`, c.email && `email ${c.email}`].filter(Boolean).join(' or ') || 'the contact details on our Company page'

export function termsOf(c: LegalCtx): LegalSection[] {
  const we = c.company
  return [
    {
      title: 'About these terms',
      body: [
        `This online store (“${c.store}”) is run by ${we}${c.gstin ? ` (GSTIN ${c.gstin})` : ''}, ${c.city}, ${c.state} (“we”, “us”). By browsing, logging in or placing an order you agree to these terms.`,
        `This is a wholesale (business-to-business) store. It is meant for shops, resellers and businesses buying for resale or business use.`,
      ],
    },
    {
      title: 'Your account',
      body: [
        'You log in with a one-time code sent to your mobile number or email. Keep your phone and email safe; orders placed after a successful login are treated as yours.',
        'Please give correct business details — name, company, GSTIN and addresses. They are printed on your GST bill and cannot always be changed after the bill is made.',
      ],
    },
    {
      title: 'Products, prices and stock',
      body: [[
        'Photos are for reference. Colour and print can look slightly different on screens, and handmade or dyed goods can vary a little from piece to piece.',
        'Prices are wholesale prices in Indian Rupees. The store shows whether GST is included or added on top. Delivery charges, if any, are told before dispatch.',
        'Minimum order quantities shown on a product apply to that product.',
        'We try to keep stock correct, but it can change quickly. If something is no longer available, we will tell you and remove or replace it only with your OK.',
        'Prices can change without notice. The price on your confirmed order is the price you pay.',
      ]],
    },
    {
      title: 'Orders and confirmation',
      body: [
        'Placing an order sends us your request. It becomes a confirmed order when we confirm it — usually on WhatsApp or by email — and a GST bill is made.',
        'We may refuse or cancel an order, for example when stock runs out, a price was shown wrongly, or details cannot be verified. Any amount you already paid for it is refunded in full.',
      ],
    },
    {
      title: 'Payment',
      body: [
        'Payment is made as agreed on your bill — for example bank transfer or UPI to the account printed on it. We do not take card payments on this website.',
        'Goods are dispatched after payment, unless we have agreed credit terms with you in writing. For credit orders, please pay by the due date on the bill.',
        'Only pay to the bank account or UPI ID printed on our bill. We never ask you to pay to a personal number on a phone call.',
      ],
    },
    {
      title: 'Dispatch and delivery',
      body: [
        'We pack and hand over goods to a courier or transporter, or keep them ready for pickup, as agreed. Delivery times are estimates and can change because of the transporter, weather or holidays.',
        'Please check the parcel when it arrives. If it is open, damaged or short, note it on the delivery slip and send us photos or an unboxing video within 48 hours.',
      ],
    },
    {
      title: 'Returns, exchanges and refunds',
      body: [[
        'Wholesale goods are not returnable for change of mind.',
        'If you receive a wrong, damaged or defective item, tell us within 48 hours of delivery with photos/video. After checking, we will replace it, give a credit note, or refund it.',
        'Returned goods must be unused, with tags and original packing.',
        'Refunds go back the way you paid, usually within 7 working days after we receive and check the goods.',
      ]],
    },
    {
      title: 'GST bills',
      body: [
        'Every confirmed order gets a GST bill (tax invoice) sent on WhatsApp and/or email. If your GSTIN is correct on the bill, you can claim input tax credit as the law allows.',
      ],
    },
    {
      title: 'Fair use',
      body: [[
        'Do not misuse the store — no fake orders, false details, attempts to break in, or copying our photos and content for other sites without permission.',
        'Product photos, text and designs belong to us or our suppliers.',
      ]],
    },
    {
      title: 'Responsibility',
      body: [
        `As far as the law allows, our responsibility for any order is limited to the amount paid for that order. We are not responsible for delays or losses caused by events outside our control, such as strikes, natural events or transporter problems.`,
        `${c.platform} only provides the software for this store. The sale is between you and ${we}.`,
      ],
    },
    ...(c.billTerms?.trim() ? [{ title: 'Our bill terms', body: c.billTerms.trim().split(/\n+/).map((l) => l.trim()).filter(Boolean) }] : []),
    {
      title: 'Disputes and law',
      body: [
        `These terms follow the laws of India. Please contact us first — most problems are solved quickly. Any dispute is subject to the courts at ${c.city}, ${c.state}.`,
      ],
    },
    {
      title: 'Contact',
      body: [`Questions about an order or these terms: ${contactLine(c)}.`, 'We may update these terms. The date at the top shows the latest version; orders follow the terms in force when they are confirmed.'],
    },
  ]
}

export function privacyOf(c: LegalCtx): LegalSection[] {
  const we = c.company
  return [
    {
      title: 'Who we are',
      body: [`${we}, ${c.city}, ${c.state}, runs this store and decides how your information is used. This policy explains what we collect and why, in line with India’s Digital Personal Data Protection Act, 2023.`],
    },
    {
      title: 'What we collect',
      body: [[
        'Login details: your mobile number and/or email, to send you one-time login codes.',
        'Business details you give us: name, company name, GSTIN, billing and delivery addresses.',
        'Orders: products, quantities, prices, bills, payments and messages about your orders.',
        'Your wishlist and cart, so they are there when you come back.',
        'Basic technical data: when you visit, device and browser type and IP address — used for security, such as stopping fake logins.',
      ]],
    },
    {
      title: 'Why we use it',
      body: [[
        'To log you in and keep your account safe.',
        'To take, confirm, pack and deliver your orders.',
        'To make GST bills and keep accounts, as Indian tax law requires.',
        'To send you order updates and bills on WhatsApp, SMS or email.',
        'To answer your questions and improve the store.',
      ],
      'We do not sell your personal information, and we do not use it for advertising by others.'],
    },
    {
      title: 'Who we share it with',
      body: [[
        'Couriers and transporters — your name, phone and address, to deliver.',
        'Messaging services — to send login codes, order updates and bills on WhatsApp, SMS or email.',
        `${c.platform} and its hosting, storage and security providers (such as Cloudflare), who run this store for us and may only use the data to do so.`,
        'Government and tax authorities, when the law requires it (for example GST returns).',
      ]],
    },
    {
      title: 'Cookies',
      body: ['We use only the cookies needed to keep you logged in and to keep the store secure. There are no advertising or tracking cookies.'],
    },
    {
      title: 'How long we keep it',
      body: ['Your account details are kept while you use the store. Bills and order records are kept for as long as GST and other Indian laws require, even if you close your account.'],
    },
    {
      title: 'Keeping it safe',
      body: ['Data travels over a secure (HTTPS) connection, logins need a one-time code, and only our team members who need it can see your details. No system is perfect; if we ever find a breach that affects you, we will tell you and the authorities as the law requires.'],
    },
    {
      title: 'Your rights',
      body: [[
        'See the personal details we hold about you.',
        'Correct or update them — most you can change yourself on your Account page.',
        'Ask us to delete them, except records the law makes us keep (like bills).',
        'Withdraw consent for messages that are not about your orders.',
        'Complain to us, and if not solved, to the Data Protection Board of India.',
      ]],
    },
    {
      title: 'Contact and grievances',
      body: [`For any privacy question or complaint, contact ${we}: ${contactLine(c)}. We reply within 7 days and try to solve complaints within 30 days.`, 'We may update this policy. The date at the top shows the latest version.'],
    },
  ]
}
