# PropMan accounts — one-time setup

PropMan works without this (data stays in one browser). These steps switch on accounts, sync across
devices, and the tenant portal. PropMan uses its **own** Supabase project — never Film Room's or the
site's main one (`lib/propman-config.ts` refuses those).

## 1. Create the project
1. supabase.com → **New project**. Name it `propman`. Pick the region closest to you (e.g. `us-central`/`us-east`).
2. Save the database password in your password manager. PropMan doesn't need it.

## 2. Create the tables and security rules
1. Project → **SQL Editor** → New query.
2. Paste all of [`supabase-schema.sql`](./supabase-schema.sql) → **Run**. It should finish with "Success. No rows returned".

## 3. Sign-in settings
Project → **Authentication**:
1. **URL Configuration**
   - Site URL: `https://www.njsbuilds.com`
   - Redirect URLs — add both:
     - `https://www.njsbuilds.com/propman/auth/callback`
     - `http://localhost:3000/propman/auth/callback`
2. **Sign In / Providers** → Email: enabled, **Confirm email: on** (default).
3. **Emails → SMTP Settings** (do this before inviting tenants): Supabase's built-in email only sends a
   few messages an hour. Hook up a real sender (e.g. Resend, Postmark) so sign-in links arrive reliably.

## 4. Keys
Project → **Project Settings → API** (or **API Keys**). Copy:
- **Project URL**
- **anon / publishable key** (safe for the browser — it can only do what the security rules allow)

Add them to `.env.local` and to Vercel (Production + Preview):
```
NEXT_PUBLIC_PROPMAN_SUPABASE_URL=https://<project-ref>.supabase.co
NEXT_PUBLIC_PROPMAN_SUPABASE_ANON_KEY=<anon key>
```
PropMan does **not** use the `service_role` key or the database password. Don't put those anywhere in this app.

## 5. First sign-in
1. Open `/propman/login`, enter your email, click the link in the email **on the same device/browser**.
2. You land in Settings → **Move this device's books to my account** (or **Start fresh books**).
3. Tenants: make sure each tenant record has their email, then use **Text invite / Email invite** on the
   tenant page. They sign in at `/propman/portal` with that email.

## 6. Receipts by email (optional)
1. Run `_docs/bookkeeping.sql` in the SQL editor (after `docs.sql`).
2. Make a free account at postmarkapp.com and a Server. Under **Default Inbound Stream → Settings** it shows
   an inbound address like `abc123@inbound.postmark.app`.
3. Pick a long random secret. Set the inbound webhook URL to
   `https://propman:<secret>@www.njsbuilds.com/propman/api/inbox` and check **Include raw email content** off.
4. In Vercel → Settings → Environment Variables (Production) add
   `NEXT_PUBLIC_PROPMAN_INBOX_ADDRESS` = the inbound address, and `PROPMAN_INBOX_SECRET` = the secret. Redeploy.
5. Files now shows each company's own address (the inbound address plus `+` and a code). Forward a receipt to
   it; it shows up under Needs attention within a minute while PropMan is open.

## Testing the security rules
`schema-test.mjs` runs the schema in an in-memory Postgres and checks landlord isolation, anonymous
access, the tenant portal and claim abuse (47 checks). See the comment at the top of the file to run it.

## 7. Managed properties
Run `_docs/managed.sql` in the SQL editor (adds `properties.managed_by`). Done on the live project 2026-12-09.
