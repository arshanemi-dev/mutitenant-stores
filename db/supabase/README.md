# Your own database on Supabase

This app has its **own** Supabase project and is connected to nothing else. It talks to the database
only from its server, using `DATABASE_URL`. The Supabase API keys (`NEXT_PUBLIC_SUPABASE_*`) are not used,
and the schema locks that API out, so the public key cannot read anything.

| File | What it does | When |
|---|---|---|
| `01_schema.sql` | Every table, index, trigger and rule, plus the API lock. Generated from `db/platform` + `db/store`. | First, and again after updates (it skips what is done) |
| `02_start_data.sql` | **Your** master admin login, the three plans (30 / 50 / 100 products) and two settings. No demo data. | Once, after `01_schema.sql` |

## Steps

1. **Schema:** Supabase → **SQL Editor** → New query → paste all of `01_schema.sql` → **Run**.
   It runs as one transaction, so an error changes nothing.
2. **Start data:** open `02_start_data.sql`, change the four values under *your details*
   (name, email, mobile `+91…`, a password of at least 10 characters with letters and numbers).
   Paste it in the SQL Editor and **Run**. Plan prices are examples; change them later in the master panel → Plans.
3. **Connect the app:** Supabase → **Connect** → *Transaction pooler* → copy the URI. Put it in `.env.local`
   with your database password:

   ```
   DATABASE_URL="postgresql://postgres.<project-ref>:<db-password>@<region>.pooler.supabase.com:6543/postgres"
   ```

   The connection is encrypted automatically. Demo data is never added to a real database.
4. Start the app (`npm run dev`) and log in at `http://app.localhost:3030` as the master admin. The
   login code goes to the dev inbox (`/dev/outbox`) until WhatsApp sending (MSG91) is set up.

## Later changes

New migrations go in `db/platform` or `db/store` (never edit an old one). Then run `npm run db:sql` to rebuild
`01_schema.sql`, and either run it again in the SQL Editor or simply start the app: it applies only the new steps.
Both ways record each step in `_platform_migrations`, so nothing runs twice.

## Good to know

- **Photos:** stores on "own storage" keep photos on the server's disk (`STORAGE_DIR`). On a host without a
  lasting disk (e.g. Vercel), set stores to Cloudflare R2 in the master panel.
- **The local test database** (`.data/pglite`) is not used while `DATABASE_URL` is set; it stays on your computer.
