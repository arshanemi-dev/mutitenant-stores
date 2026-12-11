// Demo data (lib/server/db/seed.ts) uses made-up mobiles +91 90000000 00…99.
// In development their messages always go to the dev inbox (/dev/outbox), even when MSG91 is set
// up: real WhatsApp to them would reach strangers, and nobody could read the demo login codes.

export const isDemoMobile = (mobile: string) => /^\+9190000000\d{2}$/.test(mobile)
