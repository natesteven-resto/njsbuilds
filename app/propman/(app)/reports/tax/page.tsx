'use client'

import Link from 'next/link'
import { useMemo, useState } from 'react'
import { strToU8, zipSync } from 'fflate'
import { ArrowRight, Check, ChevronLeft, Download, Loader2, Printer } from 'lucide-react'
import { EmptyState } from '../../../_components/EmptyState'
import { Money } from '../../../_components/Money'
import { useUI } from '../../../_components/ui'
import { categoryById } from '../../../_lib/categories'
import { toCSV } from '../../../_lib/csv'
import { fmtDate, today } from '../../../_lib/dates'
import { getFile } from '../../../_lib/files'
import { mileRate, tripValue } from '../../../_lib/mileage'
import { fmtMoney } from '../../../_lib/money'
import { useDB, useHydrated } from '../../../_lib/store'
import { buildTaxPacket, type TaxPacket } from '../../../_lib/taxpacket'
import { DOC_KINDS, type DB } from '../../../_lib/types'

const dollars = (c: number) => (c / 100).toFixed(2)
const clean = (s: string) => s.replace(/[\\/:*?"<>|#%]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60)

export default function TaxPacketPage() {
  const db = useDB()
  const hydrated = useHydrated()
  const { toast } = useUI()
  const on = today()
  // In January–April you're filing last year; after that, this year so far.
  const defaultYear = parseInt(on.slice(0, 4), 10) - (parseInt(on.slice(5, 7), 10) <= 4 ? 1 : 0)
  const [year, setYear] = useState(defaultYear)
  const [zipping, setZipping] = useState(false)
  const packet = useMemo(() => buildTaxPacket(db, year), [db, year])
  const years = useMemo(() => {
    const ys = new Set<number>([parseInt(on.slice(0, 4), 10), defaultYear])
    for (const t of db.transactions) ys.add(parseInt(t.date.slice(0, 4), 10))
    return [...ys].filter((y) => y > 1990).sort((a, b) => b - a)
  }, [db.transactions, on, defaultYear])

  if (!hydrated) return <div className="db-skel" style={{ height: 300 }} />
  if (db.properties.length === 0) return <EmptyState />

  const { se, depreciation } = packet
  const depTotal = depreciation.reduce((s, d) => s + d.total, 0)

  const download = async () => {
    setZipping(true)
    try {
      const blob = await buildZip(db, packet)
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = 'PropMan tax packet ' + year + '.zip'
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 2000)
    } catch {
      toast('Couldn’t build the zip file. Try again.')
    }
    setZipping(false)
  }

  return (
    <div className="db-page" style={{ gap: 16 }}>
      <div>
        <Link href="/propman/reports" className="db-btn db-btn-ghost db-btn-sm db-noprint" style={{ marginLeft: -10, marginBottom: 6 }}><ChevronLeft /> Reports</Link>
        <div className="db-head">
          <div>
            <h1 className="db-h1 db-display">Tax packet {year}</h1>
            <div className="db-sub">Everything your tax preparer asks for, in one place. Print it or download it and send it over.</div>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }} className="db-noprint">
            <select className="db-select" style={{ width: 'auto', height: 38 }} value={year} onChange={(e) => setYear(parseInt(e.target.value, 10))} aria-label="Tax year">
              {years.map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
            <button type="button" className="db-btn db-btn-primary" onClick={download} disabled={zipping}>{zipping ? <Loader2 className="db-spin" /> : <Download />} Download everything</button>
            <button type="button" className="db-btn" onClick={() => window.print()}><Printer /> Print</button>
          </div>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 10 }}>
        <div className="db-card db-kpi"><span className="db-kpi-label">Rents (line 3)</span><span className="db-kpi-value db-num db-income">{fmtMoney(se.grand.income, { cents: false })}</span></div>
        <div className="db-card db-kpi"><span className="db-kpi-label">Expenses (line 20)</span><span className="db-kpi-value db-num db-expense">{fmtMoney(se.grand.expenses, { cents: false })}</span><span className="db-kpi-foot">includes {fmtMoney(depTotal, { cents: false })} depreciation</span></div>
        <div className="db-card db-kpi" style={{ borderColor: 'rgba(240,180,41,0.35)' }}><span className="db-kpi-label">Income or (loss)</span><span className="db-kpi-value db-num db-brandc">{fmtMoney(se.grand.net, { cents: false })}</span><span className="db-kpi-foot">Schedule E line 21, all properties</span></div>
        <div className="db-card db-kpi"><span className="db-kpi-label">Receipts</span><span className="db-kpi-value db-num">{packet.fileCount}</span><span className="db-kpi-foot">attached to {year} transactions</span></div>
      </div>

      {packet.todo.length > 0 && (
        <div className="db-card db-card-pad">
          <div className="db-card-head"><h2 className="db-h2">Before you file</h2></div>
          <div style={{ display: 'grid', gap: 10 }}>
            {packet.todo.map((t, i) => (
              <div key={i} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', fontSize: 14 }}>
                <span className="db-faint db-num" style={{ width: 18, flex: 'none', textAlign: 'right' }}>{i + 1}.</span>
                <span style={{ flex: 1 }}>{t.text}</span>
                {t.href && <Link href={t.href} className="db-btn db-btn-sm db-btn-ghost db-noprint" aria-label="Go there"><ArrowRight /></Link>}
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="db-card">
        <div className="db-card-head" style={{ padding: '14px 16px 0' }}>
          <div>
            <h2 className="db-h2">Schedule E, Part I</h2>
            <div className="db-sub">One column per property, line by line like the form.</div>
          </div>
        </div>
        <div className="db-table-wrap" style={{ marginTop: 10 }}>
          <table className="db-table">
            <thead><tr><th className="sticky-col" style={{ width: 40 }}>Line</th><th>Description</th>{se.columns.map((p) => <th key={p.id} className="num">{p.name}</th>)}<th className="num">Total</th></tr></thead>
            <tbody>
              {se.lines.filter((l) => l.total !== 0 || l.line === 3 || l.line === 18).map((l) => (
                <tr key={l.line}>
                  <td className="sticky-col db-num db-muted">{l.line}</td><td className="wrap">{l.label}</td>
                  {l.cells.map((c, i) => <td key={i} className="num db-num">{c ? fmtMoney(c) : '—'}</td>)}
                  <td className="num db-num" style={{ fontWeight: 700 }}>{fmtMoney(l.total)}</td>
                </tr>
              ))}
              <tr className="db-total"><td className="sticky-col db-num db-muted">20</td><td>Total expenses</td>{se.totalExpenses.map((c, i) => <td key={i} className="num db-num">{fmtMoney(c)}</td>)}<td className="num db-num">{fmtMoney(se.grand.expenses)}</td></tr>
              <tr className="db-total"><td className="sticky-col db-num db-muted">21</td><td>Income or (loss)</td>{se.net.map((c, i) => <td key={i} className="num db-num">{fmtMoney(c)}</td>)}<td className="num db-num">{fmtMoney(se.grand.net)}</td></tr>
            </tbody>
          </table>
        </div>
        <div className="db-help" style={{ padding: '10px 16px 14px' }}>Each column also needs the property&rsquo;s address and the days it was rented (line 2): {se.columns.map((p) => p.name + ' — ' + [p.address, p.city, p.state, p.zip].filter(Boolean).join(', ')).join('; ')}.</div>
      </div>

      <div className="db-card">
        <div className="db-card-head" style={{ padding: '14px 16px 0' }}>
          <div>
            <h2 className="db-h2">Depreciation (Form 4562)</h2>
            <div className="db-sub">Residential rental property, straight line, mid-month. Your preparer copies these onto Form 4562.</div>
          </div>
        </div>
        <div className="db-table-wrap" style={{ marginTop: 10 }}>
          <table className="db-table">
            <thead><tr><th>Property</th><th>What</th><th>In service</th><th className="num">Basis</th><th className="num">Years</th><th className="num">Before {year}</th><th className="num">{year}</th><th className="num">Left</th></tr></thead>
            <tbody>
              {depreciation.flatMap((d) => d.assets.length === 0
                ? [<tr key={d.property.id}><td>{d.property.name}</td><td colSpan={7} className="db-faint">{d.missing.length ? 'Not set up — add its ' + d.missing.join(', ') : 'Nothing to depreciate'}</td></tr>]
                : d.assets.map((a, i) => (
                  <tr key={a.id}>
                    <td>{i === 0 ? d.property.name : ''}</td>
                    <td className="wrap">{a.label}</td>
                    <td className="db-num">{fmtDate(a.start, { year: true })}</td>
                    <td className="num"><Money cents={a.basis} noCents /></td>
                    <td className="num db-num">{a.life}</td>
                    <td className="num"><Money cents={a.before} noCents /></td>
                    <td className="num" style={{ fontWeight: 700 }}><Money cents={a.amount} noCents /></td>
                    <td className="num"><Money cents={a.left} noCents /></td>
                  </tr>
                )))}
            </tbody>
          </table>
        </div>
        <div className="db-help" style={{ padding: '10px 16px 14px' }}>Improvements use the building&rsquo;s life. Appliances, carpet and furniture can be written off faster (5 years) &mdash; your preparer can change those.</div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 16 }}>
        <div className="db-card db-card-pad">
          <div className="db-card-head"><h2 className="db-h2">Mortgage interest</h2></div>
          {packet.loans.length === 0 ? <div className="db-faint" style={{ fontSize: 14 }}>No mortgages set up. Mortgage interest you typed in is on line 12 above.</div> : (
            <div style={{ display: 'grid', gap: 8 }}>
              {packet.loans.map((l) => (
                <div key={l.loan.id} style={{ display: 'flex', gap: 8, fontSize: 14 }}>
                  <span style={{ flex: 1 }}>{l.loan.lender}<span className="db-faint"> &middot; {l.property?.name ?? ''}</span></span>
                  <Money cents={l.interest} />
                </div>
              ))}
              <div className="db-help">Match each against the lender&rsquo;s Form 1098.</div>
            </div>
          )}
        </div>
        <div className="db-card db-card-pad">
          <div className="db-card-head"><h2 className="db-h2">1099s you owe</h2></div>
          {packet.vendors1099.length === 0 ? <div className="db-faint" style={{ fontSize: 14 }}>None for {year}. (Paid by card or by your property manager doesn&rsquo;t count.)</div> : (
            <div style={{ display: 'grid', gap: 8 }}>
              {packet.vendors1099.map((v) => (
                <div key={v.vendor.id} style={{ display: 'flex', gap: 8, fontSize: 14, alignItems: 'center' }}>
                  <span style={{ flex: 1 }}>{v.vendor.name}</span>
                  <span className={'db-pill ' + (v.vendor.w9 ? 'db-pill-income' : 'db-pill-expense')}>{v.vendor.w9 ? <><Check size={11} /> W-9</> : 'Need W-9'}</span>
                  <Money cents={v.reportable} />
                </div>
              ))}
              <div className="db-help">1099-NEC, due to the vendor and the IRS by January 31, {year + 1}.</div>
            </div>
          )}
        </div>
        {packet.managers.length > 0 && (
          <div className="db-card db-card-pad">
            <div className="db-card-head"><h2 className="db-h2">Property managers</h2></div>
            <div style={{ display: 'grid', gap: 12 }}>
              {packet.managers.map((m) => (
                <div key={m.name} style={{ display: 'grid', gap: 4, fontSize: 14 }}>
                  <b>{m.name}</b>
                  <div className="db-faint" style={{ fontSize: 13 }}>{m.properties.join(', ')}</div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}><span className="db-muted">Rent and other income collected</span><Money cents={m.rent} /></div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}><span className="db-muted">Their fees</span><Money cents={m.fees} /></div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}><span className="db-muted">Repairs and bills they paid</span><Money cents={m.repairs} /></div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}><span className="db-muted">Paid out to you</span><Money cents={m.payouts} /></div>
                </div>
              ))}
              <div className="db-help">Compare with the manager&rsquo;s year-end statement and their 1099-MISC.</div>
            </div>
          </div>
        )}
      </div>

      <div className="db-help db-noprint">
        The download has the Schedule E, depreciation, 1099, transaction and mileage spreadsheets (they open in Excel or Google Sheets), a Receipts folder with every receipt attached to a {year} transaction, and a Records folder with the year&rsquo;s leases, policies and tax forms, each sorted by property.
      </div>
    </div>
  )
}

async function buildZip(db: DB, p: TaxPacket): Promise<Blob> {
  const props = new Map(db.properties.map((x) => [x.id, x]))
  const files: Record<string, Uint8Array> = {}
  const y = p.year
  const add = (name: string, rows: (string | number)[][]) => { files[name] = strToU8('﻿' + toCSV(rows)) }

  const se: (string | number)[][] = [['Schedule E ' + y], ['Line', 'Description', ...p.se.columns.map((c) => c.name), 'Total']]
  se.push(['', 'Address', ...p.se.columns.map((c) => [c.address, c.city, c.state, c.zip].filter(Boolean).join(', ')), ''])
  for (const l of p.se.lines) se.push([l.line, l.label, ...l.cells.map(dollars), dollars(l.total)])
  se.push([20, 'Total expenses', ...p.se.totalExpenses.map(dollars), dollars(p.se.grand.expenses)])
  se.push([21, 'Income or (loss)', ...p.se.net.map(dollars), dollars(p.se.grand.net)])
  add('1 Schedule E ' + y + '.csv', se)

  const dep: (string | number)[][] = [['Property', 'Asset', 'Placed in service', 'Basis', 'Recovery years', 'Method', 'Prior depreciation', y + ' depreciation', 'Remaining']]
  for (const d of p.depreciation) {
    if (!d.assets.length) dep.push([d.property.name, d.missing.length ? 'NOT SET UP: missing ' + d.missing.join(', ') : 'none', '', '', '', '', '', '', ''])
    for (const a of d.assets) dep.push([d.property.name, a.label, a.start, dollars(a.basis), a.life, 'SL / MM (MACRS GDS)', dollars(a.before), dollars(a.amount), dollars(a.left)])
  }
  add('2 Depreciation ' + y + '.csv', dep)

  const loans: (string | number)[][] = [['Lender', 'Property', y + ' interest (check against Form 1098)']]
  for (const l of p.loans) loans.push([l.loan.lender, l.property?.name ?? '', dollars(l.interest)])
  add('3 Mortgage interest ' + y + '.csv', loans)

  const v: (string | number)[][] = [['Vendor', 'Paid in ' + y, 'Reportable on 1099-NEC', 'W-9 on file', 'Phone', 'Email']]
  for (const x of p.vendors1099) v.push([x.vendor.name, dollars(x.paid), dollars(x.reportable), x.vendor.w9 ? 'yes' : 'NO', x.vendor.phone, x.vendor.email])
  add('4 1099s ' + y + '.csv', v)

  const receipts: Record<string, Uint8Array> = {}
  // One copy per file, even when a manager statement is attached to every line it produced.
  const fileName = new Map<string, string>()
  const tx: (string | number)[][] = [['Date', 'Property', 'Unit', 'Category', 'Schedule E line', 'Income/Expense', 'Amount', 'Payee', 'Memo', 'Account', 'Receipts']]
  for (const t of p.transactions) {
    const pr = props.get(t.propertyId)
    const c = categoryById(t.categoryId)
    const names: string[] = []
    for (const id of t.files ?? []) {
      let name = fileName.get(id)
      if (!name) {
        const f = await getFile(id)
        if (!f) continue
        const dot = f.name.lastIndexOf('.')
        const base = clean(t.date + ' ' + (dot > 0 ? f.name.slice(0, dot) : f.name))
        const ext = dot > 0 ? f.name.slice(dot).replace(/[^\w.]/g, '') : ''
        const folder = 'Receipts/' + clean(pr?.name ?? 'Other') + '/'
        name = folder + base + ext
        for (let n = 2; receipts[name]; n++) name = folder + base + ' (' + n + ')' + ext
        receipts[name] = new Uint8Array(await f.blob.arrayBuffer())
        fileName.set(id, name)
      }
      names.push(name.replace(/^Receipts\//, ''))
    }
    tx.push([t.date, pr?.name ?? '', pr?.units.find((u) => u.id === t.unitId)?.label ?? '', c.name, c.line && c.pl ? c.line : 'not on Sch E', t.kind, dollars(t.kind === 'income' ? t.amount : -t.amount), t.payee, t.memo, t.account, names.join('; ')])
  }
  add('5 Transactions ' + y + '.csv', tx)

  const trips = db.trips.filter((t) => t.date.startsWith(String(y))).sort((a, b) => a.date.localeCompare(b.date))
  if (trips.length) {
    const rate = mileRate(y)
    const m: (string | number)[][] = [['Mileage log ' + y + ' (IRS standard rate ' + rate + '¢ a mile, Schedule E line 6)'], ['Date', 'Property', 'Miles', 'Purpose', 'Deduction']]
    for (const t of trips) m.push([t.date, props.get(t.propertyId)?.name ?? '', t.miles, t.purpose, dollars(tripValue(t))])
    m.push(['Total', '', trips.reduce((a, t) => a + t.miles, 0), trips.length + ' trips', dollars(trips.reduce((a, t) => a + tripValue(t), 0))])
    add('6 Mileage ' + y + '.csv', m)
  }

  // Files kept for the records (leases, policies, 1098s, closing papers) from this year, by property.
  const entered = new Set(db.transactions.flatMap((t) => t.files ?? []))
  for (const doc of db.docs) {
    if (entered.has(doc.fileId) || fileName.has(doc.fileId)) continue
    if (!(doc.read?.date || doc.addedOn).startsWith(String(y))) continue
    const f = await getFile(doc.fileId)
    if (!f) continue
    const dot = f.name.lastIndexOf('.')
    const ext = dot > 0 ? f.name.slice(dot).replace(/[^\w.]/g, '') : ''
    const folder = 'Records/' + clean(props.get(doc.propertyId ?? '')?.name ?? 'All properties') + '/' + clean(DOC_KINDS.find((k) => k.id === doc.kind)?.label ?? 'Other') + '/'
    const base = clean((doc.read?.date || doc.addedOn) + ' ' + (doc.read?.vendor || (dot > 0 ? f.name.slice(0, dot) : f.name)))
    let name = folder + base + ext
    for (let n = 2; receipts[name]; n++) name = folder + base + ' (' + n + ')' + ext
    receipts[name] = new Uint8Array(await f.blob.arrayBuffer())
    fileName.set(doc.fileId, name)
  }

  const lines = [
    `PropMan tax packet for ${y} — ${db.settings.businessName}`,
    `Made ${today()}.`,
    '',
    `Rents (Schedule E line 3): $${dollars(p.se.grand.income)}`,
    `Total expenses (line 20): $${dollars(p.se.grand.expenses)}`,
    `Income or (loss) (line 21): $${dollars(p.se.grand.net)}`,
    '',
    'Files:',
    '  1 Schedule E — one column per property, like the form.',
    '  2 Depreciation — each building and improvement, for Form 4562.',
    '  3 Mortgage interest — check against each lender’s Form 1098.',
    '  4 1099s — vendors you paid $' + (y >= 2026 ? '2,000' : '600') + '+ by check, cash or bank transfer.',
    '  5 Transactions — every ' + y + ' transaction with its category.',
    ...(trips.length ? ['  6 Mileage — each drive for the rentals, at the IRS rate (included in line 6).'] : []),
    '  Receipts — every receipt, bill and manager statement attached to a ' + y + ' transaction, in a folder per property.',
    '  Records — leases, insurance, tax forms and other papers from ' + y + ' kept in Files, by property.',
  ]
  if (p.todo.length) lines.push('', 'Still to check:', ...p.todo.map((t, i) => `  ${i + 1}. ${t.text}`))
  files['README.txt'] = strToU8(lines.join('\r\n'))

  const zipped = zipSync({ ...files, ...receipts }, { level: 6 })
  return new Blob([zipped as BlobPart], { type: 'application/zip' })
}
