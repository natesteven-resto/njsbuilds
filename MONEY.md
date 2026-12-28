# Money

A private money manager at `/money`: automatic bank downloads, a weekly AI audit, and a debt payoff plan.

With nothing configured it runs on an invented sample household, read-only. The steps below switch it to real data. The same checklist, with live status, is on `/money/settings`.

## What it does

| Screen | What it answers |
|---|---|
| Overview | Debt-free date, this week, biggest leaks, open questions |
| Debt destroyer | Which card to pay first, why, and what any extra payment buys |
| Money leaks | Every subscription, fee, habit and price increase, ranked by yearly cost |
| Monthly plan | Every dollar of income assigned: cut, keep, automate |
| Wealth roadmap | The order of operations from here to long-term security |
| What's this? | One-tap answers for charges the app does not recognize |
| Weekly report | The Monday audit, written by Claude from the computed numbers |

All arithmetic (cash flow, recurring detection, payoff simulation, leak ranking) is plain TypeScript in `lib/money/` and is covered by tests. The AI reads the finished numbers and writes the commentary; it does not do the math.

## Setup

1. **Database.** A Supabase project used only by this app. Run `supabase/money/001_init.sql` in its SQL editor. Under Authentication, turn off public sign-ups first, then create one user (your email and a strong password) with "Auto Confirm User" ticked. An unconfirmed address is refused.
2. **Bank data.** Create a Plaid account. Start with `sandbox` keys to try the flow with fake banks, then switch to `production`. In the Plaid dashboard, add `https://<your-domain>/money/accounts` as an allowed redirect URI if you connect banks that use OAuth.
3. **Environment variables** on Vercel (Production):

| Name | Value |
|---|---|
| `NEXT_PUBLIC_MONEY_SUPABASE_URL` | Project URL |
| `NEXT_PUBLIC_MONEY_SUPABASE_ANON_KEY` | Publishable (anon) key |
| `MONEY_SUPABASE_SERVICE_ROLE_KEY` | Secret (service role) key |
| `MONEY_OWNER_EMAIL` | The one email allowed in |
| `MONEY_ENCRYPTION_KEY` | 32 random bytes, base64. Keep a copy: without it, banks must be reconnected |
| `PLAID_CLIENT_ID`, `PLAID_SECRET`, `PLAID_ENV` | From Plaid. `PLAID_ENV` is `sandbox` or `production` |
| `PLAID_REDIRECT_URI` | Optional. Same URL as registered with Plaid |
| `CRON_SECRET` | Long random value. Vercel sends it to the scheduled routes |
| `ANTHROPIC_API_KEY` | Already set on this project |
| `RESEND_API_KEY` | Already set on this project |
| `MONEY_TZ` | Optional. Default `America/Chicago` |
| `MONEY_REDACT` | Optional. Comma-separated words (your first and last name, for example) removed from everything sent to the AI |

   Generate a key or secret with:

   ```
   node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
   ```

4. **Deploy**, open `/money`, sign in, turn on authenticator codes in Settings, then connect banks on the Accounts page.

## Schedule

`vercel.json` runs a sync every day and the audit every Monday morning. On the Hobby plan the start time is approximate (within the hour). "Sync now" and "Run an audit now" do the same on demand.

## Security model

- Read-only. Nothing in this app can move money.
- Bank sign-in happens in Plaid's window. The app stores one access token per bank, encrypted with `MONEY_ENCRYPTION_KEY` (AES-256-GCM).
- Every `money_*` table has row-level security on with no policies, and no grants to the public roles. Only the server, using the service role key, can read or write.
- One owner. Middleware gates `/money` and `/api/money`, and every page and action checks again. Who you are, and whether an authenticator code is required, is decided by the auth server's answer for your token, never by the contents of the session cookie. The cookie is `httpOnly`.
- The weekly audit sends Claude a summary: account names with last four digits, balances, rates, merchants, amounts, dates and your notes. No email, internal ids, or full account numbers. Names are dropped from person-to-person payments (Zelle, Venmo, Cash App, Apple Cash), and anything listed in `MONEY_REDACT` is removed.

## Development

```
npm run dev
node --import ./scripts/money-ts-resolve.mjs --test scripts/money-engine.test.ts
```

The AI's output is budgeting and debt guidance, not licensed investment, tax or legal advice.
