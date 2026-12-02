# PropMan — roadmap

**PropMan** (short for Property Manager; renamed from "Doorbooks" on 2026-12-01). Old `/doorbooks` URLs redirect here.
Dev home: https://www.njsbuilds.com/propman (route `app/propman`, no auth yet, data in localStorage `njs:propman:v1`).

## What it is
QuickBooks, but only for rentals, and for the **individual landlord** with a handful of doors, not management companies.
It's a secretary: every morning it says what needs you (late rent, a lease running out, a leaking dishwasher, filters
due) and keeps everything else (books, tenant info, repair history) organized and out of the way.

Principles:
- **Property first.** Every dollar, tenant, issue and reminder belongs to a property (and optionally a unit).
- **Today is home.** The app opens to what needs attention, not a chart.
- **Clean and quiet.** One primary action per screen, sensible defaults, no accountant-speak.
- **Tenants get a login** (later) to pay, see their lease and send requests. Landlord sees it all on Today.

## Done
### Phase 1: books (2026-11-13)
- Properties + units, Schedule E chart of accounts, payee memory, P&L by property, Schedule E Part I, monthly trend, CSV export, print.

### Phase 1.5: the secretary (2026-12-01)
- **Today** (home): "Needs you" list built from late/due rent, leases ending in 60 days, urgent/stale/scheduled issues,
  due/overdue reminders, and vacancies, each with a one-tap action. Next-two-weeks strip. Rent / open issues / occupancy tiles.
- **Tenants**: their own records (contact, lease dates, rent due day, deposit, notes, move-out). Current/past, search,
  per-tenant page with this month's status, payment history, issues, call/text/email.
- **Maintenance**: repairs, incidents, complaints, inspections, turnovers. Status (open → scheduled → waiting → done),
  priority, vendor, a running log of notes, and "Add a bill" which books the expense and links it to the issue.
- **Schedule**: one-off and recurring reminders (monthly / quarterly / 6-mo / yearly) with landlord starter ideas.
  Checking one off rolls it to the next date.
- **Books** moved under its own nav group (Overview / Transactions / Reports).
- Quick add (`N` or the + button): rent payment, expense, issue, reminder, tenant.
- Data model v2 with automatic migration from v1 (unit tenant names → tenant records).
- Settings: rent grace period (days before rent shows as late).

## Next
### Phase 2: accounts, sync, tenant login (the big one)
Everything in PropMan today lives in one browser. Tenant login, receipts, and using it from your phone *and*
your laptop all need a real backend.
- Supabase: `_docs/supabase-schema.sql` (needs updating for tenants / issues / reminders). RLS by `owner_id`.
- Landlord auth: magic link (+ Apple sign-in for the iOS app).
- **Tenant portal** at `/propman/portal`: tenant signs in by magic link sent to the email on their tenant record.
  They see their lease, balance, payment history; submit maintenance requests (with photos), which land as issues
  on the landlord's Today. RLS: a tenant can read only their own tenant row, their unit's issues, their payments.
- Storage adapter: `_lib/store.ts` keeps the same action API; persistence moves to Supabase with an offline queue.
  One tap "move my local books to my account".
- **Receipts**: photo/PDF attachments on transactions and issues → Supabase Storage.
- Route guard like Film Room's middleware, scoped to `/propman`.

### Phase 3: money in and out
- **Banking (sort of)**: CSV import from the bank first (match rows → properties/categories with payee rules),
  Plaid later if worth the cost.
- Rent payments through the tenant portal (Stripe ACH), auto-recorded as rent income.
- Late fees auto-calculated from lease terms.
- Deposits ledger: held / returned / applied, per tenant.

### Phase 4: paperwork & notices
- Lease documents per tenant (upload, expiry tracked; e-sign later).
- Notice templates (rent increase, entry notice, late notice, non-renewal), filled from tenant data.
- Move-in / move-out inspection checklists with photos.
- Email/SMS digest of the Today list ("3 things need you").
- Vendor book (plumber, HVAC, handyman) with phone numbers and history.

### Phase 5: iPhone app
- Expo (same stack as Hoop Pilot / Chalk), bundle `com.natesteven.propman`.
- Share `_lib/` as a package (`packages/propman-core`): types, categories, reports, agenda, dates, money.
- Today, quick add with camera, offline at the property.
- Build method: local Xcode archive, never without an explicit "Build" from Nate.

### Later
- Mileage log (Schedule E line 6), depreciation schedule (27.5-yr) → line 18, CPA share link.
- Multi-entity: NJS Properties LLC vs S&H Ranch LLC as separate books.

## Domain / naming
- (Checked for the old name "Doorbooks") doorbooks.com, doorbooks.app, rentbooks.com and unitbooks.com are taken. `landlordledger.com`, `keyledger.com` and `doorledger.com` had no DNS on 2026-11-13 (likely available; confirm at a registrar).
- PropMan domains not checked yet.
- Own domain later; njsbuilds.com/propman stays the dev/preview home.
