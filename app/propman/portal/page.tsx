'use client'

import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, DoorOpen, LogOut, Plus, Send, Wrench } from 'lucide-react'
import { getSupabase } from '../_lib/cloud'
import { categoryById } from '../_lib/categories'
import { fmtDate, relDay, today } from '../_lib/dates'
import { fmtMoney } from '../_lib/money'

interface Home {
  tenant_id: string; tenant_name: string; property_name: string; address: string; city: string; state: string; zip: string
  unit_label: string; single_unit: boolean; rent: number; due_day: number; lease_start: string | null; lease_end: string | null
  deposit: number | null; landlord_name: string; paid_this_month: number; late_fee?: number | null
}
interface Payment { id: string; date: string; category_id: string; amount: number; memo: string }
interface PortalIssue {
  id: string; title: string; details: string; kind: string; status: string; reported_on: string; scheduled_for: string | null; resolved_on: string | null
  notes: { at: string; author: 'landlord' | 'tenant'; text: string }[]
}

const STATUS: Record<string, string> = { open: 'Received', scheduled: 'Scheduled', waiting: 'In progress', done: 'Done' }

export default function PortalPage() {
  const router = useRouter()
  const sb = getSupabase()
  const [state, setState] = useState<'loading' | 'ready' | 'none' | 'off'>(sb ? 'loading' : 'off')
  const [email, setEmail] = useState('')
  const [home, setHome] = useState<Home | null>(null)
  const [payments, setPayments] = useState<Payment[]>([])
  const [issues, setIssues] = useState<PortalIssue[]>([])
  const [asking, setAsking] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    if (!sb) return
    const { data: { session } } = await sb.auth.getSession()
    if (!session) { router.replace('/propman/portal/login'); return }
    setEmail(session.user.email ?? '')
    await sb.rpc('portal_claim')
    const { data, error: e } = await sb.rpc('portal_home')
    if (e) { setError(e.message); setState('ready'); return }
    const h = (data as Home[] | null)?.[0] ?? null
    setHome(h)
    if (!h) { setState('none'); return }
    const [p, i] = await Promise.all([sb.rpc('portal_payments', { p_tenant_id: h.tenant_id }), sb.rpc('portal_issues', { p_tenant_id: h.tenant_id })])
    setPayments((p.data as Payment[]) ?? [])
    setIssues((i.data as PortalIssue[]) ?? [])
    setState('ready')
  }, [sb, router])

  useEffect(() => {
    const t = setTimeout(() => { void load() }, 0)
    return () => clearTimeout(t)
  }, [load])

  const signOut = async () => { await sb?.auth.signOut(); router.replace('/propman/portal/login') }

  if (state === 'off') return <Centered><div className="db-muted">The tenant portal isn&rsquo;t switched on yet.</div></Centered>
  if (state === 'loading') return <Centered><div className="db-skel" style={{ height: 120, width: 320 }} /></Centered>
  if (state === 'none') {
    return (
      <Centered>
        <div style={{ fontWeight: 650 }}>No lease found for {email}</div>
        <div className="db-muted">Ask your landlord to add this email to your tenant record, then sign in again.</div>
        <button type="button" className="db-btn" onClick={signOut}><LogOut /> Sign out</button>
      </Centered>
    )
  }
  if (!home) return <Centered><div className="db-error">{error || 'Something went wrong.'}</div></Centered>

  const on = today()
  const dueDate = on.slice(0, 7) + '-' + String(home.due_day).padStart(2, '0')
  const lateFee = Number(home.late_fee ?? 0)
  const owed = Math.max(0, Number(home.rent) + lateFee - Number(home.paid_this_month))
  const where = home.single_unit ? home.property_name : home.property_name + ' · ' + home.unit_label

  return (
    <div className="db-main" style={{ marginLeft: 0, paddingBottom: 48 }}>
      <div className="db-wrap" style={{ maxWidth: 720 }}>
        <div className="db-page">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span className="db-brand-mark" style={{ width: 32, height: 32 }}><DoorOpen size={18} /></span>
              <div>
                <div className="db-brand-name db-display" style={{ fontSize: 16 }}>{home.landlord_name}</div>
                <div className="db-sub" style={{ fontSize: 12 }}>Tenant portal</div>
              </div>
            </div>
            <button type="button" className="db-btn db-btn-ghost db-btn-sm" onClick={signOut}><LogOut /> Sign out</button>
          </div>

          <div>
            <h1 className="db-h1 db-display">Hi, {/^the /i.test(home.tenant_name) ? home.tenant_name : home.tenant_name.split(' ')[0]}</h1>
            <div className="db-sub">{where} &middot; {[home.address, home.city, home.state].filter(Boolean).join(', ')}</div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
            <div className="db-card db-kpi">
              <span className="db-kpi-label">This month</span>
              <span className={'db-kpi-value db-num ' + (owed === 0 ? 'db-income' : '')}>{owed === 0 ? 'Paid' : fmtMoney(owed, { cents: false })}</span>
              <span className="db-kpi-foot">{owed === 0 ? 'Thank you!' : 'Due ' + fmtDate(dueDate) + ' (' + relDay(dueDate, on) + ')'}</span>
              {owed > 0 && lateFee > 0 && <span className="db-kpi-foot">Includes a {fmtMoney(lateFee, { cents: false })} late fee</span>}
            </div>
            <div className="db-card db-kpi">
              <span className="db-kpi-label">Rent</span>
              <span className="db-kpi-value db-num">{fmtMoney(Number(home.rent), { cents: false })}</span>
              <span className="db-kpi-foot">Due on day {home.due_day}</span>
            </div>
            <div className="db-card db-kpi">
              <span className="db-kpi-label">Lease</span>
              <span className="db-kpi-value" style={{ fontSize: 18 }}>{home.lease_end ? 'Ends ' + fmtDate(home.lease_end, { year: true }) : 'Month-to-month'}</span>
              <span className="db-kpi-foot">{home.lease_start ? 'Since ' + fmtDate(home.lease_start, { year: true }) : ''}{home.deposit ? ' · ' + fmtMoney(Number(home.deposit), { cents: false }) + ' deposit' : ''}</span>
            </div>
          </div>

          <section>
            <div className="db-card-head" style={{ marginBottom: 10 }}>
              <h2 className="db-h2">Maintenance requests</h2>
              <button type="button" className="db-btn db-btn-primary db-btn-sm" onClick={() => setAsking(true)}><Plus /> New request</button>
            </div>
            {asking && <RequestForm tenantId={home.tenant_id} onDone={() => { setAsking(false); void load() }} onCancel={() => setAsking(false)} />}
            {issues.length === 0 && !asking ? (
              <div className="db-card db-card-pad db-faint">No requests yet. If something breaks, send it here so there&rsquo;s a record.</div>
            ) : (
              <div style={{ display: 'grid', gap: 10 }}>
                {issues.map((i) => <IssueCard key={i.id} issue={i} onChange={load} />)}
              </div>
            )}
          </section>

          <section>
            <h2 className="db-h2" style={{ marginBottom: 10 }}>Payments</h2>
            {payments.length === 0 ? <div className="db-card db-card-pad db-faint">No payments recorded yet.</div> : (
              <div className="db-list">
                {payments.map((p) => (
                  <div key={p.id} className="db-li" style={{ cursor: 'default' }}>
                    <span className="db-num db-muted" style={{ width: 92, flex: 'none', fontSize: 13 }}>{fmtDate(p.date, { year: true })}</span>
                    <span className="db-li-main"><span className="db-li-title" style={{ display: 'block', fontWeight: 550 }}>{categoryById(p.category_id).name}</span>{p.memo && <span className="db-li-sub" style={{ display: 'block' }}>{p.memo}</span>}</span>
                    <span className="db-num db-income" style={{ fontWeight: 650 }}>{fmtMoney(Number(p.amount))}</span>
                  </div>
                ))}
              </div>
            )}
            <div className="db-help" style={{ marginTop: 8 }}>Online rent payment is coming. For now, pay the way you always have.</div>
          </section>
        </div>
      </div>
    </div>
  )
}

function Centered({ children }: { children: React.ReactNode }) {
  return <div style={{ minHeight: '100dvh', display: 'grid', placeItems: 'center', padding: 20 }}><div className="db-card db-card-pad" style={{ maxWidth: 420, display: 'grid', gap: 12, textAlign: 'center', justifyItems: 'center' }}>{children}</div></div>
}

function RequestForm({ tenantId, onDone, onCancel }: { tenantId: string; onDone: () => void; onCancel: () => void }) {
  const [title, setTitle] = useState('')
  const [details, setDetails] = useState('')
  const [kind, setKind] = useState('repair')
  const [urgent, setUrgent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!title.trim()) { setError('What’s the problem?'); return }
    setBusy(true)
    const { error: err } = await getSupabase()!.rpc('portal_open_issue', { p_tenant_id: tenantId, p_title: title, p_details: details, p_kind: kind, p_urgent: urgent })
    setBusy(false)
    if (err) setError(err.message.includes('too many') ? 'You’ve sent a lot of requests today. Call your landlord if it’s urgent.' : err.message)
    else onDone()
  }
  return (
    <form className="db-card db-card-pad db-form" style={{ marginBottom: 10 }} onSubmit={submit}>
      <div className="db-chips">
        {[['repair', 'Something’s broken'], ['incident', 'Something happened'], ['complaint', 'Complaint'], ['other', 'Other']].map(([id, label]) => (
          <button key={id} type="button" className="db-chip db-chip-sm" aria-pressed={kind === id} onClick={() => setKind(id)}>{label}</button>
        ))}
      </div>
      <div className="db-field"><label className="db-label" htmlFor="r-t">What&rsquo;s going on?</label><input id="r-t" className="db-input" autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Kitchen sink is leaking" maxLength={200} /></div>
      <div className="db-field"><label className="db-label" htmlFor="r-d">Details</label><textarea id="r-d" className="db-input db-textarea" rows={3} value={details} onChange={(e) => setDetails(e.target.value)} placeholder="Where, since when, best time to come by…" maxLength={5000} /></div>
      <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 14 }}><input type="checkbox" checked={urgent} onChange={(e) => setUrgent(e.target.checked)} /> Urgent (water, heat, safety, locked out)</label>
      <div className="db-help">For emergencies like fire or a gas smell, call 911 first.</div>
      {error && <div className="db-error" role="alert">{error}</div>}
      <div style={{ display: 'flex', gap: 8 }}>
        <button type="submit" className="db-btn db-btn-primary" disabled={busy} style={{ flex: 1, height: 42 }}><Send /> {busy ? 'Sending…' : 'Send request'}</button>
        <button type="button" className="db-btn" onClick={onCancel} style={{ height: 42 }}>Cancel</button>
      </div>
    </form>
  )
}

function IssueCard({ issue, onChange }: { issue: PortalIssue; onChange: () => void }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const send = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!text.trim()) return
    setBusy(true)
    const { error } = await getSupabase()!.rpc('portal_add_note', { p_issue_id: issue.id, p_text: text })
    setBusy(false)
    if (!error) { setText(''); onChange() }
  }
  const Icon = issue.status === 'done' ? CheckCircle2 : issue.status === 'open' ? AlertTriangle : Wrench
  return (
    <div className="db-card db-card-pad" style={{ display: 'grid', gap: 10 }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
        <Icon size={18} style={{ flex: 'none', marginTop: 2, color: issue.status === 'done' ? 'var(--db-income)' : 'var(--db-brand)' }} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 650 }}>{issue.title}</div>
          <div className="db-sub" style={{ fontSize: 13 }}>
            Sent {fmtDate(issue.reported_on)} &middot; {STATUS[issue.status] ?? issue.status}
            {issue.status === 'scheduled' && issue.scheduled_for ? ' for ' + fmtDate(issue.scheduled_for) : ''}
            {issue.status === 'done' && issue.resolved_on ? ' ' + fmtDate(issue.resolved_on) : ''}
          </div>
        </div>
      </div>
      {issue.details && <div className="db-muted" style={{ fontSize: 14, whiteSpace: 'pre-wrap' }}>{issue.details}</div>}
      {issue.notes.length > 0 && (
        <div className="db-timeline">
          {issue.notes.map((n, k) => <div key={k} className="db-note"><small>{n.author === 'tenant' ? 'You' : 'Landlord'} &middot; {new Date(n.at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</small>{n.text}</div>)}
        </div>
      )}
      {issue.status !== 'done' && (
        <form onSubmit={send} style={{ display: 'flex', gap: 8 }}>
          <input className="db-input" style={{ height: 38 }} value={text} onChange={(e) => setText(e.target.value)} placeholder="Add a message" aria-label="Add a message" maxLength={5000} />
          <button type="submit" className="db-btn" style={{ height: 38 }} disabled={busy || !text.trim()} aria-label="Send"><Send /></button>
        </form>
      )}
    </div>
  )
}
