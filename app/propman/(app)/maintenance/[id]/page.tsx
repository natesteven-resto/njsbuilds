'use client'

import Link from 'next/link'
import { useParams } from 'next/navigation'
import { useMemo, useState } from 'react'
import { Check, ChevronLeft, DoorOpen, Pencil, Plus, RotateCcw, Send } from 'lucide-react'
import { Attachments } from '../../../_components/Attachments'
import { TxList } from '../../../_components/TxList'
import { useUI } from '../../../_components/ui'
import { unitName } from '../../../_lib/agenda'
import { fmtDate, today } from '../../../_lib/dates'
import { fmtMoney } from '../../../_lib/money'
import { vendorFor } from '../../../_lib/vendors'
import { addIssueNote, updateIssue, useDB, useHydrated } from '../../../_lib/store'
import { ISSUE_KINDS, ISSUE_STATUSES, type IssueStatus } from '../../../_lib/types'

export default function IssueDetailPage() {
  const { id } = useParams<{ id: string }>()
  const db = useDB()
  const hydrated = useHydrated()
  const { openIssue, openTx, openLetter, toast } = useUI()
  const [note, setNote] = useState('')
  const [share, setShare] = useState(false)
  const issue = db.issues.find((i) => i.id === id)
  const txs = useMemo(() => (issue ? db.transactions.filter((t) => issue.transactionIds.includes(t.id)) : []), [db.transactions, issue])

  if (!hydrated) return <div className="db-skel" style={{ height: 300 }} />
  if (!issue) {
    return (
      <div className="db-hero">
        <h1 className="db-display">Issue not found</h1>
        <p>It may have been deleted, or this link came from another device.</p>
        <Link href="/propman/maintenance" className="db-btn">All issues</Link>
      </div>
    )
  }

  const p = db.properties.find((x) => x.id === issue.propertyId)
  const u = p?.units.find((x) => x.id === issue.unitId)
  const tenant = db.tenants.find((t) => t.id === issue.tenantId)
  const cost = txs.reduce((a, t) => a + t.amount, 0)
  const vendor = vendorFor(db, issue.vendor)

  const setStatus = (status: IssueStatus) => {
    updateIssue(issue.id, { status, resolvedOn: status === 'done' ? today() : undefined })
    toast(status === 'done' ? 'Marked done' : 'Status: ' + ISSUE_STATUSES.find((s) => s.id === status)?.label)
  }
  const submitNote = (e: React.FormEvent) => {
    e.preventDefault()
    if (!note.trim()) return
    addIssueNote(issue.id, note, share && !!issue.tenantId)
    setNote('')
  }

  return (
    <div className="db-page" style={{ maxWidth: 860 }}>
      <div>
        <Link href="/propman/maintenance" className="db-btn db-btn-ghost db-btn-sm" style={{ marginLeft: -10, marginBottom: 6 }}><ChevronLeft /> Maintenance</Link>
        <div className="db-head">
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', gap: 6, marginBottom: 6, flexWrap: 'wrap' }}>
              <span className="db-pill db-pill-muted">{ISSUE_KINDS.find((k) => k.id === issue.kind)?.label}</span>
              {issue.openedBy === 'tenant' && <span className="db-pill db-pill-muted" style={{ color: 'var(--db-info)' }}>Tenant request</span>}
              {issue.priority === 'urgent' && issue.status !== 'done' && <span className="db-pill db-pill-expense">Urgent</span>}
              <span className={'db-pill ' + (issue.status === 'done' ? 'db-pill-income' : 'db-pill-brand')}>{ISSUE_STATUSES.find((s) => s.id === issue.status)?.label}</span>
            </div>
            <h1 className="db-h1 db-display">{issue.title}</h1>
            <div className="db-sub">
              {p && <Link href={'/propman/properties/' + p.id} style={{ color: 'inherit' }}>{unitName(p, u)}</Link>}
              {tenant && <> &middot; <Link href={'/propman/tenants/' + tenant.id} style={{ color: 'inherit' }}>{tenant.name}</Link></>}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {issue.status !== 'done'
              ? <button type="button" className="db-btn db-btn-primary" onClick={() => setStatus('done')}><Check /> Mark done</button>
              : <button type="button" className="db-btn" onClick={() => setStatus('open')}><RotateCcw /> Reopen</button>}
            {tenant && issue.status !== 'done' && <button type="button" className="db-btn" onClick={() => openLetter({ tenantId: tenant.id, kind: 'entry', issueId: issue.id })}><DoorOpen /> Entry notice</button>}
            <button type="button" className="db-btn" onClick={() => openIssue({ edit: issue })}><Pencil /> Edit</button>
          </div>
        </div>
      </div>

      {issue.status !== 'done' && (
        <div className="db-seg" role="group" aria-label="Status" style={{ alignSelf: 'start', justifySelf: 'start' }}>
          {ISSUE_STATUSES.filter((s) => s.id !== 'done').map((s) => <button key={s.id} type="button" aria-pressed={issue.status === s.id} onClick={() => setStatus(s.id)}>{s.label}</button>)}
        </div>
      )}

      <div className="db-card db-card-pad">
        <dl className="db-dl">
          <dt>Reported</dt><dd>{fmtDate(issue.reportedOn, { year: true })}</dd>
          {issue.scheduledFor && <><dt>Scheduled</dt><dd>{fmtDate(issue.scheduledFor, { year: true })}</dd></>}
          {issue.resolvedOn && <><dt>Resolved</dt><dd>{fmtDate(issue.resolvedOn, { year: true })}</dd></>}
          <dt>Handled by</dt><dd>{vendor
            ? <><Link href={'/propman/vendors/' + vendor.id} style={{ color: 'inherit', fontWeight: 600 }}>{vendor.name}</Link>{vendor.phone ? <> &middot; <a href={'tel:' + vendor.phone.replace(/[^\d+]/g, '')} style={{ color: 'inherit' }}>{vendor.phone}</a></> : null}</>
            : issue.vendor || <span className="db-faint">Not assigned</span>}</dd>
          <dt>Details</dt><dd style={{ whiteSpace: 'pre-wrap' }}>{issue.details || <span className="db-faint">None</span>}</dd>
        </dl>
      </div>

      <div className="db-card db-card-pad">
        <div className="db-card-head"><h2 className="db-h2">Photos {issue.files?.length ? <span className="db-faint" style={{ fontSize: 14, fontWeight: 500 }}>{issue.files.length}</span> : null}</h2></div>
        <Attachments ids={issue.files ?? []} onChange={(files) => updateIssue(issue.id, { files: files.length ? files : undefined })} addLabel="Add photo" empty="Before-and-after photos, the damage, the vendor’s quote. Kept on this device." />
      </div>

      <div className="db-card db-card-pad">
        <div className="db-card-head"><h2 className="db-h2">Log</h2></div>
        <div className="db-timeline">
          <div className="db-note"><small>{fmtDate(issue.reportedOn, { year: true })}</small>{issue.openedBy === 'tenant' ? 'Sent from the tenant portal' : 'Reported'}{tenant ? ' by ' + tenant.name : ''}.</div>
          {[
            ...issue.notes.map((n, i) => ({ at: n.at, key: n.id ?? String(i), node: (
              <div key={n.id ?? i} className="db-note" style={n.author === 'tenant' ? { borderLeftColor: 'var(--db-info)' } : undefined}>
                <small>
                  {n.author === 'tenant' ? (tenant?.name ?? 'Tenant') : 'You'} &middot; {new Date(n.at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
                  {n.author !== 'tenant' && issue.tenantId ? (n.shared ? ' \u00b7 shared with tenant' : ' \u00b7 private') : ''}
                </small>
                {n.text}
              </div>
            ) })),
            // Entry notices sent about this repair.
            ...db.letters.filter((l) => l.issueId === issue.id).map((l) => ({ at: l.createdAt, key: l.id, node: (
              <div key={l.id} className="db-note" style={{ borderLeftColor: 'var(--db-brand)' }}>
                <small>You &middot; {new Date(l.createdAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</small>
                Entry notice sent to {tenant?.name ?? 'the tenant'}: {l.subject}
              </div>
            ) })),
          ].sort((x, y) => x.at - y.at).map((e) => e.node)}
        </div>
        <form onSubmit={submitNote} style={{ display: 'flex', gap: 8, marginTop: 14 }}>
          <input className="db-input" style={{ height: 40 }} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add an update: called plumber, tenant not home…" aria-label="Add a note" />
          <button type="submit" className="db-btn" style={{ height: 40 }} disabled={!note.trim()} aria-label="Add note"><Send /></button>
        </form>
        {issue.tenantId && tenant?.portalLinked && (
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13.5, marginTop: 8 }} className="db-muted">
            <input type="checkbox" checked={share} onChange={(e) => setShare(e.target.checked)} /> Share this update with {tenant.name} in their portal
          </label>
        )}
      </div>

      <div>
        <div className="db-card-head" style={{ marginBottom: 6 }}>
          <h2 className="db-h2">Costs {cost > 0 && <span className="db-num db-expense" style={{ fontSize: 15, marginLeft: 6 }}>{fmtMoney(cost)}</span>}</h2>
          <button type="button" className="db-btn db-btn-sm" onClick={() => openTx({ prefill: { kind: 'expense', categoryId: issue.kind === 'turnover' ? 'cleaning_maintenance' : 'repairs', propertyId: issue.propertyId, unitId: issue.unitId, payee: issue.vendor, memo: issue.title, issueId: issue.id } })}><Plus /> Add a bill</button>
        </div>
        {txs.length === 0 ? <div className="db-card db-card-pad db-faint">No bills yet. Adding one here records the expense in your books and links it to this issue.</div> : <TxList txs={txs} properties={db.properties} showProperty={false} />}
      </div>
    </div>
  )
}
