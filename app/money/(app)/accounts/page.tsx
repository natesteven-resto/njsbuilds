import Link from 'next/link'

import { setupStatus } from '@/lib/money/config'
import { getSnapshot } from '@/lib/money/store'
import type { Account } from '@/lib/money/types'
import { fmtDay, usd } from '@/lib/money/util'

import { Footnote, PageHead } from '../../_ui/kit'
import { AccountEditor, AddAccount, BankActions, ConnectBank, SyncNow } from './client'

export const metadata = { title: 'Accounts' }

const GROUPS: { type: Account['type']; title: string; owes: boolean }[] = [
  { type: 'credit', title: 'Credit cards', owes: true },
  { type: 'depository', title: 'Checking and savings', owes: false },
  { type: 'loan', title: 'Loans', owes: true },
  { type: 'investment', title: 'Investments and retirement', owes: false },
  { type: 'other', title: 'Other', owes: false },
]

function ago(iso: string | null): string {
  if (!iso) return 'not synced yet'
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000))
  if (mins < 2) return 'just now'
  if (mins < 60) return `${mins} min ago`
  if (mins < 60 * 36) return `${Math.round(mins / 60)} hr ago`
  return `${Math.round(mins / 1440)} days ago`
}

export default async function AccountsPage() {
  const snap = await getSnapshot()
  const setup = setupStatus()
  const live = snap.mode === 'live'
  const ready = live && setup.bank && setup.encryption

  return (
    <>
      <PageHead
        eyebrow="Accounts"
        title="What the app can see"
        right={<>{live && snap.items.length > 0 && <SyncNow />}<ConnectBank ready={ready} /></>}
      >
        Connect each bank and card once. Balances and transactions then arrive on their own every day. Read-only: nothing here can move money.
      </PageHead>

      {!ready && (
        <div className="card" role="note" style={{ marginBottom: 16 }}>
          <strong>{live ? 'Bank connection is not switched on yet.' : 'You are looking at sample data.'}</strong>{' '}
          <span className="sub">Connecting real accounts needs a few one-time setup steps.</span>{' '}
          <Link href="/money/settings" style={{ textDecoration: 'underline' }}>See the checklist</Link>
        </div>
      )}

      {snap.items.length > 0 && (
        <div className="card flush" style={{ marginBottom: 16 }}>
          <div style={{ padding: '16px 20px 10px' }}><h2 className="h2">Connections</h2></div>
          <div className="rows">
            {snap.items.map((i) => (
              <div className="row" key={i.id} style={{ flexWrap: 'wrap' }}>
                <div style={{ flex: 1, minWidth: 180 }}>
                  <strong>{i.institution}</strong>{' '}
                  {i.status === 'ok' ? <span className="pill good">✓ Connected</span> : i.status === 'login_required' ? <span className="pill warn">⚠ Needs you to sign in again</span> : <span className="pill bad">✕ Not updating</span>}
                  <div className="small sub">{i.accountCount} account{i.accountCount === 1 ? '' : 's'} · updated {ago(i.lastSyncedAt)}</div>
                </div>
                {live && <BankActions itemId={i.id} name={i.institution} needsLogin={i.status !== 'ok'} />}
              </div>
            ))}
          </div>
        </div>
      )}

      {GROUPS.map((g) => {
        const list = snap.accounts.filter((a) => a.type === g.type)
        if (!list.length) return null
        const total = list.filter((a) => !a.hidden).reduce((s, a) => s + a.balance, 0)
        return (
          <div className="card flush" key={g.type} style={{ marginBottom: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', padding: '16px 20px 10px' }}>
              <h2 className="h2">{g.title}</h2>
              <span className="tnum" style={{ fontWeight: 700 }}>{usd(total)}{g.owes ? <span className="small dim" style={{ fontWeight: 500 }}> owed</span> : null}</span>
            </div>
            <div className="rows">
              {list.map((a) => (
                <div className="row" key={a.id} style={{ flexWrap: 'wrap', opacity: a.hidden ? 0.55 : 1 }}>
                  <div style={{ flex: 1, minWidth: 200 }}>
                    <strong style={{ fontWeight: 600 }}>{a.name}</strong>{a.mask ? <span className="dim"> ••{a.mask}</span> : null}
                    {a.isManual && <span className="pill" style={{ marginLeft: 8 }}>Entered by hand</span>}
                    {a.hidden && <span className="pill" style={{ marginLeft: 8 }}>Left out</span>}
                    <div className="small sub">
                      {a.institution}
                      {g.owes && <> · {a.apr != null ? <>{a.apr}% APR <span className="dim">({a.aprSource === 'manual' ? 'you entered' : 'from the bank'})</span></> : <span className="warn">⚠ rate unknown</span>}</>}
                      {g.owes && a.minPayment != null && <> · {usd(a.minPayment)} minimum</>}
                      {a.dueDate && <> · due {fmtDay(a.dueDate)}</>}
                      {a.promoApr != null && a.promoEnds && <> · {a.promoApr}% promo to {fmtDay(a.promoEnds)}, {a.promoEnds.slice(0, 4)}</>}
                    </div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div className="tnum" style={{ fontWeight: 700 }}>{usd(a.balance, { cents: true })}</div>
                    {a.creditLimit ? <div className="small dim">of {usd(a.creditLimit)} limit</div> : null}
                  </div>
                  {live && <AccountEditor a={{ id: a.id, name: a.name, type: a.type, isManual: a.isManual, hidden: a.hidden, balance: a.balance, apr: a.apr, minPayment: a.minPayment, creditLimit: a.creditLimit, promoApr: a.promoApr, promoEnds: a.promoEnds, dueDate: a.dueDate }} />}
                </div>
              ))}
            </div>
          </div>
        )
      })}

      {live && <AddAccount />}
      <Footnote>
        Your bank sign-in happens in the bank provider&apos;s own window and is never seen or stored by this app. The app keeps only a read-only access token per bank, encrypted, and you can cut any connection here at any time.
      </Footnote>
    </>
  )
}
