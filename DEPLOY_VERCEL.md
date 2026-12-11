# Go live on Vercel — blousekart.com

| Address | What opens there |
|---|---|
| `app.blousekart.com` | Login, master panel, store admin panels |
| `{slug}.blousekart.com` | Each store (for example `rani.blousekart.com`) |
| `blousekart.com`, `www.blousekart.com` | Sent on to `app.blousekart.com` (Shopify is closed) |
| `your-project.vercel.app` | Login and panels too, so you can start before the domain is ready |

The settings are in **`.env.vercel.local`** (git-ignored, never commit it). It already holds fresh production secrets, your R2 keys and your MSG91 keys.

---

## 1. Database (Supabase): about 5 minutes

1. Open your Supabase project, then **SQL Editor → New query**.
2. Paste `db/supabase/01_schema.sql` and click **Run**.
3. Open `db/supabase/02_start_data.sql`. Change the master admin name, email and mobile at the top. Then run it.
4. Click **Connect** (top bar), then **Transaction pooler**, and copy the URI. It uses port 6543.
5. In `.env.vercel.local`, replace the whole `DATABASE_URL=` line with that URI. Put your database password in place of `[YOUR-PASSWORD]`.
   - Copy it exactly from Supabase. The server part (for example `aws-1-ap-south-1.pooler.supabase.com`) changes from project to project; a wrong one gives "tenant/user … not found".
   - If the password has `@ # / ?` in it, reset it in Supabase to letters and numbers only.

More detail is in `db/supabase/README.md`.

## 2. Code on GitHub

This folder is its own git repository (`arshanemi-dev/mutitenant-stores`). Push `main` to GitHub.

## 3. Make the Vercel project

1. On vercel.com, click **Add New → Project** and import `mutitenant-stores`.
   - Framework: Next.js (it is picked for you). Leave the Root Directory as it is.
2. Open **Environment Variables**, click **Import .env**, and choose `.env.vercel.local`. You can also paste the whole file into the first box.
   - Choose the **Production** environment.
3. Click **Deploy**.

`vercel.json` already sets two things:
- The server region is **Mumbai (`bom1`)**, close to an India Supabase project. If your Supabase region is not Mumbai, change `bom1` to the region nearest to it.
- An **hourly job** at `/api/cron/run` runs the plan clock, message retries and upload cleanup. Vercel sends `CRON_SECRET` with each call. Hobby plans allow this.

## 4. Check that it works, then add the domain

**First open `https://<your-project>.vercel.app/api/health`.** It says in plain words what is wrong, if anything:

| It says | Fix |
|---|---|
| `"ok": true` | All good. Open `https://<your-project>.vercel.app/login` |
| `settings` … names a setting | That setting is missing or too short in Vercel → fix it → Redeploy |
| `database` … "tenant/user … not found" | Copy the Transaction pooler URI again from Supabase → Connect |
| `database` … "password authentication failed" | Wrong password inside `DATABASE_URL` |
| `database` … "Tables are missing" | Run `01_schema.sql` in the Supabase SQL editor |
| `masterAdmin` … "No master admin yet" | Fill in and run `02_start_data.sql` |

After any change in Vercel settings: **Deployments → ⋯ → Redeploy**.

### Domain: move all of blousekart.com to Vercel (Shopify closed)

**A. Free the domain from Shopify**
1. Shopify admin → **Settings → Domains** → open `blousekart.com` → **Remove**. Do the same for `www.blousekart.com`.
2. Then close the shop: **Settings → Plan → Deactivate store**. Download anything you want to keep first (products CSV, orders, customers).

The domain itself is registered at **GoDaddy**, so it stays yours after Shopify is closed.

**B. Add the domains in Vercel**

Vercel → Project → **Settings → Domains → Add**, one by one:
- `blousekart.com`
- `www.blousekart.com`
- `app.blousekart.com`
- `*.blousekart.com`

**C. Point GoDaddy at Vercel**

Store addresses like `rani.blousekart.com` use a wildcard (`*`), and a wildcard works best when Vercel runs the DNS.

1. GoDaddy → **My Products → blousekart.com → DNS → Nameservers → Change → "I'll use my own nameservers"**.
2. Enter `ns1.vercel-dns.com` and `ns2.vercel-dns.com`, then save.
3. Wait 10 minutes to a few hours. All four domains turn green in Vercel and HTTPS starts by itself.

Then `blousekart.com` opens `app.blousekart.com` (the login page), and each store opens at `{slug}.blousekart.com`.

> If you add email on blousekart.com later (for `SMTP_…`), add its MX/TXT records in **Vercel → Domains → blousekart.com → DNS Records**, not in GoDaddy: after this change, Vercel runs the DNS.

## 5. Let browsers upload photos to R2 (CORS): one time

Photos go straight from the browser to R2, so the bucket must accept uploads from your site.

Cloudflare → **R2 → barmetocatalogs → Settings → CORS Policy → Add**, then paste:

```json
[
  {
    "AllowedOrigins": ["https://app.blousekart.com", "http://app.localhost:3030", "http://localhost:3030"],
    "AllowedMethods": ["PUT", "GET", "HEAD"],
    "AllowedHeaders": ["content-type"],
    "MaxAgeSeconds": 3600
  }
]
```

Without this, photo upload fails with a "CORS" error in the browser.

## 6. Messages

| What | Status in `.env.vercel.local` | What to do |
|---|---|---|
| WhatsApp OTP (MSG91) | filled | Nothing |
| SMS backup OTP | empty | Optional. Add the MSG91 DLT SMS template ID to `MSG91_SMS_TEMPLATE_ID` |
| WhatsApp bill PDF | empty | Optional. Add the approved template name to `MSG91_WA_BILL_TEMPLATE` |
| Email (invites, email OTP) | empty | Make a mailbox (for example `no-reply@blousekart.com`), then fill `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS` |

If you change a setting in Vercel, then go to **Deployments → ⋯ → Redeploy**.

Even with no email set up, the master panel shows every **invite link** with a **Copy** button. You can send it to the store owner yourself on WhatsApp.

## 7. First login and first store

1. Open `https://app.blousekart.com`. Log in with the master email or mobile you set in step 1.3. You get a WhatsApp OTP.
2. **Master → Admins → New**: create the store owner, then copy the invite link and send it.
3. **Master → Stores → New**: pick the owner, set the slug (for example `rani`), and assign a plan.
4. The store is live at `https://rani.blousekart.com`.

## 8. Quick checks after going live

- [ ] `/api/health` shows `"ok": true`, and `https://blousekart.com` opens `https://app.blousekart.com/login`
- [ ] Master login works (OTP arrives on WhatsApp)
- [ ] A product photo uploads and shows on the store
- [ ] On a store: add to cart, then Share; the OTP arrives and the order appears in the admin panel
- [ ] Vercel → Project → **Schedules** (or Cron Jobs) shows `hourly-run` with a 200 result

## Notes

- **Photos:** `R2_PUBLIC_URL` is the `r2.dev` address. That is fine to start, but Cloudflare limits its speed. Later, connect a custom domain such as `img.blousekart.com` to the bucket and put it in `R2_PUBLIC_URL`.
  - Because Vercel runs your DNS, add that subdomain as a CNAME record in Vercel DNS, following the target that Cloudflare R2 shows.
- **Backups:** Supabase Free has no point-in-time restore. Download a backup now and then from Supabase → Database → Backups, or move to the Pro plan.
- **Secrets:** `DATA_ENCRYPTION_KEY` locks saved keys (like a store's own database password). **Never change it** after going live, or the saved keys can no longer be read.
