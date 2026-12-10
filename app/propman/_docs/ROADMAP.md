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
### Phase 2: accounts, sync, tenant login (built 2026-12-02, waiting on the Supabase project)
Built; switches on once the PropMan Supabase project exists and its keys are set. Steps: [SETUP.md](./SETUP.md).
- Own Supabase project (`NEXT_PUBLIC_PROPMAN_SUPABASE_*`); refuses the site's or Film Room's project.
- Schema + row level security in `supabase-schema.sql`. Every cross-record link is a composite FK with `book_id`,
  so nothing can point into another landlord's books. Tenants have **no** table access; they use `portal_*`
  functions only. `schema-test.mjs` checks all of this (47 checks).
- Magic-link sign-in for landlords (`/propman/login`) and tenants (`/propman/portal/login`), PKCE callback at
  `/propman/auth/callback`. Tenants are linked to their tenant record by confirmed email (`portal_claim`).
- Sync (`_lib/cloud.ts`): signed-in landlords load their books from the cloud; every change is diffed into row
  upserts/deletes and saved in the background. Refreshes on focus and every minute (tenant requests show up).
  Settings → Account: move this device's books up, start fresh, retry after an error, sign out.
- **Tenant portal** (`/propman/portal`): this month's balance, rent and due day, lease and deposit, payment
  history, maintenance requests (with urgent flag) and a message thread per request. Requests land on the
  landlord's Today. Landlord notes are private unless "Share with tenant" is ticked.
- Tenant page: portal status + Text / Email invite.

Still to do in Phase 2:
- Realtime instead of 60-second refresh.
- Tenant-side photo upload on requests.

### Bank import (built 2026-12-02, first piece of Phase 3)
- **Books → Bank import** (`/propman/import`, also an Import button on Transactions). Choose the account, drop in
  the bank's CSV. Read on the device; only the transactions added are saved.
- Reads Chase, Capital One, Amex, Wells Fargo (no header row), Bank of America (summary rows on top) and similar:
  one signed Amount column or Debit/Credit columns; card files where positive = a charge are detected. A Columns
  panel fixes anything it guessed wrong.
- Each line is matched, in order: already in the books (same amount within 3 days) → skipped; your saved rule;
  a current tenant's name → Rent for their unit; a past transaction from the same merchant; a unique rent amount.
- Picking a property/category on one line fills every other line from the same merchant. "Not a rental — skip".
- Choices are remembered as bank rules (`settings.bankRules`, `books.bank_rules` in the cloud) and the bank's
  original text is kept on the transaction (`bankText` / `bank_text`). Undo right after import.
- Logic in `_lib/bank.ts`; `_docs/bank-test.mts` checks it (21 checks).

### Deposits and late fees (built 2026-12-02)
- **Late fee** (Settings): none, flat $, or % of rent. Charged once when a month's rent isn't paid in full by the
  end of the grace period. Today shows "owes $X · includes $50 late fee" with **Waive fee** (undo-able, stored per
  month on the tenant). Record payment books a leftover fee as Late fees. The tenant portal shows the same balance
  (`portal_home.late_fee`, same rules as `rentLines`).
- **Deposits** (tenant page): on the lease / received / returned / kept / holding now, with the ledger. "Record it
  in the books" for deposits collected before PropMan. **Settle deposit** at move-out: deductions with reasons
  (unpaid rent, damage, cleaning, other), refund worked out, booked as refund + income + a balancing "Deposit
  kept" line, and an itemized statement to copy, email or text. Undo right after.
- Today: "Settle X's deposit, due back by …" after a move-out (Settings → days to return, default 30).
- Transactions can name a tenant (`tenantId` / `transactions.tenant_id`); deposit rows without one are matched
  by unit and dates.

### Mortgages (built 2026-12-02)
- **Mortgage** card on each property: lender, monthly payment, rate, balance (from a statement), optional escrow
  for taxes / insurance, due day. Shows what's left, paid-this-month, the last three splits and interest so far
  this year (to check against the lender's Form 1098).
- **Record payment** splits it: escrow first, then a month's interest on the current balance, the rest to
  principal (extra payments go to principal). Every part is editable to match the statement; it won't save until
  the parts add up. Booked as Mortgage interest (line 12), Mortgage principal (not on P&L), Property taxes /
  Insurance, all tagged with `loanId`.
- **Bank import** spots a line equal to a loan's payment (or a lender you mapped before) and splits it on import,
  oldest first so each month uses the new balance. A payment already in the books as split rows is a duplicate.
- Today: "Next two weeks" shows upcoming mortgage payments; an FYI if one wasn't recorded a week after it was due.
- Sync: `loans` table + `transactions.loan_id`.

### Taxes: depreciation, tax packet, receipts in the cloud (built 2026-12-04)
- **Depreciation** card on each property: price, purchase date, closing costs, land value (with a helper that
  uses the county appraiser's land share) and the first-rented date. MACRS residential 27.5 years (commercial 39),
  straight line, mid-month. Capital improvements are added automatically, each from its own date.
  Feeds Schedule E line 18 (unless depreciation was typed in by hand for that property and year). `_lib/depreciation.ts`.
  DB: `properties.land_value`, `closing_costs`, `in_service_date`.
- **Tax packet** (`/propman/reports/tax`): totals, a "before you file" checklist (depreciation not set up, 1098s to
  check, manager 1099-MISC, W-9s, 1099-NEC deadline, "Other" items), Schedule E, Form 4562 detail, mortgage
  interest, 1099s, property managers. Print, or download a zip with the CSVs and a Receipts folder.
- **Receipts and photos sync**: signed-in landlords' files are copied to the private `propman` bucket at
  `<book>/<file id>/<name>`; another device fetches the copy the first time it opens one. `_lib/filesync.ts`.
- Manager reports: rent lines name the tenant living in the unit when the statement doesn't.

### Phase 3: money in and out
- **Banking**: bank CSV import and mortgage splits are done (above). Next: true-up interest to the Form 1098,
  match a bank line to an existing manual entry instead of skipping it, Plaid later if worth the cost.
- Rent payments through the tenant portal (Stripe ACH), auto-recorded as rent income.
- Per-tenant late fee terms (today it's one setting for everyone); daily late fees.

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

## Receipts and photos (done)
- Attach receipts/bills (photos or PDFs) to any transaction; photos on any maintenance issue.
- Kept on the device in IndexedDB; photos shrunk to ~1800px JPEG first. Records hold only file ids (`files text[]` on transactions and issues).
- Full-screen viewer: swipe through, save, remove. Paperclip on transactions that have one.
- Backup export/import includes the files (base64), so moving devices keeps them.
- Later: upload to Supabase Storage when signed in so files follow you across devices; tenant-portal photo uploads.


## Vendors (done)
- Vendor list (name, trade, phone, email, notes, other names, W-9 on file, "no 1099").
- Payments and jobs match a vendor by payee / "handled by" name, so existing and imported data counts; renaming keeps the old name as an alias.
- 1099-NEC tracking per tax year: $2,000 threshold from 2026 ($600 before), card payments excluded; January focuses on last year.
- "From your books" suggests payees you've paid for work who aren't vendors yet.
- Later: 1099 reminder on Today in January; vendor portal / invoices.

## Notices and letters (done)
- Letter writer on every tenant: late rent reminder, lease renewal offer, notice of entry, move-out instructions, welcome letter, blank letter.
- Filled in from the books (what's owed, lease dates, rent, deposit, return deadline, the repair); every line editable.
- Email / Text / Copy / Print; sending logs the letter on the tenant (`letters` table), entry notices also show in the repair's log.
- Shortcuts: Today "Send reminder" on late rent and "Offer renewal" on ending leases; "Entry notice" on repairs.
- Settings: your phone and how tenants pay, added to letters.
- Later: formal state-specific notices (pay-or-quit), e-signature for renewals.

- **Books → Manager reports** (`/propman/import/manager`). Upload a property manager's owner statement (PDF, photo,
  Excel, CSV, Word, email/HTML). `/propman/api/read-report` (signed-in landlords with books only) sends it to Claude
  (claude-opus-5-5, structured output, server-side refusal fallback) with the owner's properties; the answer comes back
  as coded lines. Review screen checks our totals against the report's, flags lines already in the books, and books
  the rest under the account "Managed by <manager>" (kept off the owner's 1099s) with the report attached.
  Uses the site's existing ANTHROPIC_API_KEY (Vercel, Production).
- **Forms**: phone numbers format as you type ((316) 555-0100); properties pick their state from a list; ZIPs format.

### Simpler layout (built 2026-12-04)
- Sidebar cut to Today, Properties, Tenants, Maintenance, Money, Import, Reports (+ Settings). Grouped pages get a small tab bar (`_components/SectionTabs.tsx`): Maintenance = Repairs / Vendors / Reminders; Money = Overview / Transactions.
- Import is one front door: bank CSVs are read on the page, anything else is handed to the manager-report reader (`_lib/handoff.ts`).
- Older manager-import rows with payee "Rent" get the tenant's name (`rentPayeeFixes`, run from AppShell).

### Cash flow calendar (built 2026-12-04)
- Money → Cash flow (`/propman/cashflow`, `_lib/forecast.ts`): month grid with each day's items and that night's bank balance, like njsbuilds.com/forcast.
- Starts from a balance the landlord types in (dated). Past days use bank-account transactions from the books (manager and card accounts don't count). Future days are projected from: rent for self-managed units, each manager's usual payout, open loans' payments, bills that repeat in bank history (monthly: 2 of last 3 months; yearly: 10–14 months ago), and items the landlord adds. A projection is dropped for a month once the real one is in the books.
- Saved in `settings.forecast` → `books.forecast` jsonb (column added 2026-12-04).


## Managed properties (built 2026-12-09)
- **Who finds tenants and collects rent?** on the property form: **I do** (default) or **A management company** + its
  name (`Property.managedBy`, `properties.managed_by`; `_docs/managed.sql`, run on the live project 2026-12-09).
- A managed property gets no vacancy, rent due/late, late fee, lease ending or deposit-to-settle items on Today, and
  is left out of the rent tile and occupancy (Today: "3/4 · 2 managed"). Units without a tenant read "Managed by X";
  tenants there are optional. `isManaged()` in `_lib/reports.ts`; `rentLines` / `rentStatus` skip managed properties.
- Cash flow treats it as paid through the manager (as it already guessed from recent "Managed by …" entries).
- Manager reports: properties added from a report start as managed by that company, and after an import PropMan
  offers to mark the report's other properties as managed.

## Companies
- [x] One account, several companies (QuickBooks-style switcher at the top of the sidebar). Each company is its own books row; nothing is shared. Switching reloads the app.
- [ ] Rename / delete a company from Settings (rename works today via Business name).
- [x] Share a company with a partner by email (Settings → People): "Can make changes" or "View only". Only the owner adds or removes people. Database part: _docs/partners.sql.


## Mortgages
- [x] Fill in a mortgage from a photo or PDF of the monthly statement (api/read-loan).
- [x] Match your Form 1098: type or read Box 1, and PropMan moves the difference between interest and principal on that year's payments (cash unchanged, one Undo).

## Files
- Files page (`/propman/files`): every receipt, bill, lease, tax form and repair photo, grouped by property, filtered by year, kind and status, searchable. Each shows **In the books** (with the entries it's on), **Kept** (records only), or **Needs attention**.
- Add from the Files page, a property's Files card, or **+ → Snap a receipt** (camera on phones). Signed in, `api/read-doc` reads each file: kind, vendor, date, total, items, suggested category, and the property when an address is printed on it.
- Needs attention: pick money out / money in / just keep it, the property and category, then **Add to the books** (one entry with the file attached). If a bank-imported entry has the same amount within 10 days it offers **Attach** instead, so nothing is counted twice. Undo on every step.
- Today shows "N files need a few words"; the tax packet lists them as a to-do, sorts receipts into a folder per property, and adds a Records folder (leases, policies, 1098s) by property.
- Cloud: `docs` table (`_docs/docs.sql`, run once). Until it's run, Files are kept on the device and carried up the first time the account opens after the update.
- **Split between properties** on a file in Needs attention: one entry per property, all carrying the file (Split evenly handles the odd cent). Works with Attach too: the bank entry becomes the first share and the rest are added beside it.
- **Missing receipts** (Files, `_lib/receipts.ts`): expenses of $75+ in repairs, supplies, cleaning, improvements, legal, advertising, licenses, auto and other, this year and last, with nothing attached (manager-account rows and loan payments skipped). **Add receipt** attaches a photo and lists it in Files; **No receipt** hides it (`settings.noReceipt`, synced in `books.prefs`). Tax packet to-do.

## Mileage
- `/propman/mileage` and **+ → Log a drive**: property, miles there and back (filled from the last trip there), date, what for. Deducted at the IRS standard rate (`_lib/mileage.ts`, `IRS_RATES`; add each new year's rate when the IRS announces it in December).
- Added to Schedule E line 6 per property (`buildScheduleE`), `6 Mileage YYYY.csv` in the tax packet zip, and a to-do line. Cloud: `trips` table.

## Receipts by email
- Each company gets a private address: the mail service's inbound address with `+<32-hex code>` (`book_inbox`, `inbox_code()` / `inbox_new_code()`). Shown on Files to the owner and editors once `NEXT_PUBLIC_PROPMAN_INBOX_ADDRESS` is set.
- Postmark inbound posts each email to `/propman/api/inbox` (optional `PROPMAN_INBOX_SECRET`, sent as the webhook URL's basic-auth password). `_lib/inboundmail.ts` keeps photo/PDF attachments (skipping inline logos) or, when there are none, the email itself as locked-down HTML/text. `inbox_drop()` (anon, code-checked, 10 files/email, ~8 MB each, 100 waiting per company) stores them in `inbox`.
- The app (owner/editor, open) moves them into Files every minute and on focus (`_lib/inbox.ts`), deterministic doc id `mail-<id>` so two devices don't double up, then deletes the inbox row; signed in, each is read like an upload.
- Cloud for all three: `_docs/bookkeeping.sql` (trips, `books.prefs`, inbox). Until it's run, trips and No receipt marks stay on the device and are carried up afterwards.
