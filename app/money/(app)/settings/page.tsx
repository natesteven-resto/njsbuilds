import { hasAuthenticator } from '@/lib/money/auth'
import { setupStatus } from '@/lib/money/config'
import { getAnalysis, getSnapshot } from '@/lib/money/store'
import { usd } from '@/lib/money/util'

import { Card, PageHead } from '../../_ui/kit'
import { Authenticator, ProfileForm } from './client'

export const metadata = { title: 'Settings' }

function Step({ done, title, children }: { done: boolean; title: string; children: React.ReactNode }) {
  return (
    <li style={{ display: 'flex', gap: 12 }}>
      <span className={`pill ${done ? 'good' : 'warn'}`} style={{ flex: 'none', height: 24 }}>{done ? '✓ Done' : '○ To do'}</span>
      <div style={{ minWidth: 0 }}><strong>{title}</strong><div className="small sub" style={{ marginTop: 2 }}>{children}</div></div>
    </li>
  )
}

const Env = ({ children }: { children: string }) => <code style={{ background: 'var(--m-raise)', padding: '1px 6px', borderRadius: 5, fontSize: 12.5 }}>{children}</code>

export default async function SettingsPage() {
  const [snap, a] = await Promise.all([getSnapshot(), getAnalysis()])
  const setup = setupStatus()
  const live = snap.mode === 'live'
  const mfa = live ? await hasAuthenticator() : false
  const allSet = setup.database && setup.encryption && setup.bank && setup.ai && setup.cron && snap.items.length > 0

  return (
    <>
      <PageHead eyebrow="Settings" title="Setup and preferences">
        {live ? 'Tell the app about you, and keep the door locked.' : 'The app is running on sample data. The checklist below is everything needed to switch it to your own.'}
      </PageHead>

      <div style={{ display: 'grid', gap: 16, maxWidth: 860 }}>
        {!allSet && (
          <Card title="Setup checklist" hint="One time. Each value goes into the site's environment settings on Vercel; none of them belongs in code.">
            <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 16 }}>
              <Step done={setup.database} title="A private database and your sign-in">
                A Supabase project used only by this app. Run <Env>supabase/money/001_init.sql</Env> in it, turn off public sign-ups under Authentication, create your user there with auto-confirm ticked, then set <Env>NEXT_PUBLIC_MONEY_SUPABASE_URL</Env>, <Env>NEXT_PUBLIC_MONEY_SUPABASE_ANON_KEY</Env>, <Env>MONEY_SUPABASE_SERVICE_ROLE_KEY</Env> and <Env>MONEY_OWNER_EMAIL</Env>.
              </Step>
              <Step done={setup.encryption} title="An encryption key for bank tokens">
                32 random bytes in <Env>MONEY_ENCRYPTION_KEY</Env>. Keep a copy somewhere safe: without it, connected banks have to be connected again.
              </Step>
              <Step done={setup.bank} title="A Plaid account, for automatic bank downloads">
                Create it at plaid.com, then set <Env>PLAID_CLIENT_ID</Env>, <Env>PLAID_SECRET</Env> and <Env>PLAID_ENV</Env> (<Env>sandbox</Env> to try it with fake banks, <Env>production</Env> for real ones).{setup.bankEnv ? ` Currently: ${setup.bankEnv}.` : ''}
              </Step>
              <Step done={setup.ai} title="The AI key for the weekly audit">
                <Env>ANTHROPIC_API_KEY</Env>. Your site already has one for production. Without it the report is still written, from the rules alone.
              </Step>
              <Step done={setup.cron} title="A secret for the Monday schedule">
                A long random value in <Env>CRON_SECRET</Env>, so only the scheduler can trigger the daily sync and the Monday audit.
              </Step>
              <Step done={setup.email} title="Email for reports and questions">
                <Env>RESEND_API_KEY</Env>. Your site already has one.
              </Step>
              <Step done={snap.items.length > 0 && live} title="Connect your first bank">
                On the Accounts page, once the steps above are done.
              </Step>
            </ol>
          </Card>
        )}

        <Card title="About you" hint="The more of this that is filled in, the more specific the advice.">
          {live
            ? <ProfileForm profile={snap.profile} autoBuffer={usd(a.plan.bufferTarget)} autoExtra={usd(a.plan.extraDebt)} />
            : <p className="sub">Available once the app is connected to your own database. In sample mode nothing can be saved.</p>}
        </Card>

        {live && <Card title="Sign-in security"><Authenticator on={mfa} /></Card>}

        <Card title="What this app does with your data">
          <ul className="sub" style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 8 }}>
            <li><strong style={{ color: 'var(--m-ink)' }}>Read-only.</strong> It can see balances and transactions. It cannot pay, transfer, or change anything at any bank.</li>
            <li><strong style={{ color: 'var(--m-ink)' }}>Your bank password never touches it.</strong> You sign in inside the bank provider&apos;s own window. The app stores one access token per bank, encrypted with a key that is not in the database.</li>
            <li><strong style={{ color: 'var(--m-ink)' }}>The database is locked to the server.</strong> No table can be read with the site&apos;s public key or by any signed-in user; only the server, after it confirms it is you.</li>
            <li><strong style={{ color: 'var(--m-ink)' }}>What the AI sees.</strong> Once a week (or when you press the button), a summary goes to Anthropic&apos;s Claude: account names with their last four digits, balances, rates, merchant names, amounts, dates, and your notes above. Never your email or bank sign-in, and never a full account number (the app is never given one). The other person&apos;s name is dropped from Zelle, Venmo and similar payments, and any words you list in <Env>MONEY_REDACT</Env> (your own name, for example) are removed. Anthropic keeps API request data for a limited time; the model this app uses requires 30-day retention on the account.</li>
            <li><strong style={{ color: 'var(--m-ink)' }}>Leaving.</strong> Disconnecting a bank on the Accounts page revokes its token and deletes its accounts and transactions here.</li>
          </ul>
        </Card>
      </div>
    </>
  )
}
