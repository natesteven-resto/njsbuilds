'use client'

import { useEffect, useRef, useState } from 'react'
import { Download, Plus, RotateCcw, Smartphone, Sparkles, Trash2, Upload } from 'lucide-react'
import { AccountCard } from '../../_components/AccountCard'
import { PartnersCard } from '../../_components/PartnersCard'
import { useUI } from '../../_components/ui'
import { downloadText } from '../../_lib/csv'
import { centsToInput, parseMoney } from '../../_lib/money'
import type { LateFee } from '../../_lib/types'
import { today } from '../../_lib/dates'
import { allFiles, clearFiles, filesForBackup, fmtSize, restoreBackupFiles, type BackupFile } from '../../_lib/files'
import { exportJSON, importJSON, loadSample, resetDB, updateSettings, usedFileIds, useDB, useHydrated } from '../../_lib/store'
import { phoneInput } from '../../_lib/format'

export default function SettingsPage() {
  const db = useDB()
  const hydrated = useHydrated()
  const { toast } = useUI()
  const [newAccount, setNewAccount] = useState('')
  const [confirmReset, setConfirmReset] = useState(false)
  const [confirmSample, setConfirmSample] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const [stored, setStored] = useState<{ count: number; bytes: number } | null>(null)
  const used = usedFileIds(db)
  const usedKey = [...used].sort().join(',')
  useEffect(() => {
    void allFiles().then((fs) => {
      const mine = fs.filter((f) => usedKey.split(',').includes(f.id))
      setStored({ count: mine.length, bytes: mine.reduce((a, f) => a + f.size, 0) })
    })
  }, [usedKey])

  if (!hydrated) return <div className="db-skel" style={{ height: 300 }} />

  const addAccount = () => {
    const a = newAccount.trim()
    if (!a || db.settings.accounts.includes(a)) return
    updateSettings({ accounts: [...db.settings.accounts, a] })
    setNewAccount('')
  }
  const removeAccount = (a: string) => updateSettings({ accounts: db.settings.accounts.filter((x) => x !== a) })

  const onImport = async (file: File) => {
    const text = await file.text()
    const res = importJSON(text)
    let restored = 0
    if (res.ok) {
      try {
        const files = (JSON.parse(text) as { files?: BackupFile[] }).files
        if (Array.isArray(files)) restored = await restoreBackupFiles(files)
      } catch { /* the books came in; the files didn't */ }
      toast('Imported ' + res.properties + ' properties and ' + res.transactions + ' transactions' + (restored ? ' with ' + restored + ' receipts and photos' : ''))
    } else toast(res.error)
    if (fileRef.current) fileRef.current.value = ''
  }

  // The backup carries the receipts and photos too, so a new phone or computer gets everything.
  const exportBackup = async () => {
    const files = used.size ? await filesForBackup(used) : []
    const text = files.length ? JSON.stringify({ ...JSON.parse(exportJSON()), files }, null, 2) : exportJSON()
    downloadText('propman-backup-' + today() + '.json', text, 'application/json')
    toast(files.length ? 'Backup downloaded with ' + files.length + ' receipts and photos' : 'Backup downloaded')
  }

  const hasData = db.properties.length > 0 || db.transactions.length > 0
  const bytes = typeof window !== 'undefined' ? JSON.stringify(db).length : 0

  return (
    <div className="db-page" style={{ maxWidth: 720 }}>
      <div>
        <h1 className="db-h1 db-display">Settings</h1>
        <div className="db-sub">Business, accounts and your data.</div>
      </div>

      <AccountCard />
      <PartnersCard />

      <div className="db-card db-card-pad" style={{ display: 'grid', gap: 12 }}>
        <h2 className="db-h2">Business</h2>
        <div className="db-field">
          <label className="db-label" htmlFor="s-name">Business name</label>
          <input id="s-name" className="db-input" value={db.settings.businessName} onChange={(e) => updateSettings({ businessName: e.target.value })} placeholder="NJS Properties LLC" />
          <div className="db-help" style={{ marginTop: 6 }}>Shown on the dashboard and printed reports.</div>
        </div>
        <div className="db-field">
          <label className="db-label" htmlFor="s-grace">Rent grace period (days)</label>
          <input id="s-grace" className="db-input db-num" style={{ maxWidth: 120 }} inputMode="numeric" value={String(db.settings.graceDays ?? 5)} onChange={(e) => { const n = parseInt(e.target.value.replace(/\D/g, ''), 10); updateSettings({ graceDays: Number.isFinite(n) ? Math.min(n, 28) : 0 }) }} />
          <div className="db-help" style={{ marginTop: 6 }}>How many days after the due date before Today flags rent as late.</div>
        </div>
        <LateFeeField />
        <div className="db-field">
          <label className="db-label" htmlFor="s-deprtn">Days to return a deposit after move-out</label>
          <input id="s-deprtn" className="db-input db-num" style={{ maxWidth: 120 }} inputMode="numeric" value={String(db.settings.depositReturnDays ?? 30)} onChange={(e) => { const n = parseInt(e.target.value.replace(/\D/g, ''), 10); updateSettings({ depositReturnDays: Number.isFinite(n) ? Math.min(n, 90) : 0 }) }} />
          <div className="db-help" style={{ marginTop: 6 }}>Set by your state (often 14 to 45 days). Today reminds you before it runs out.</div>
        </div>
      </div>

      <div id="letters" className="db-card db-card-pad" style={{ display: 'grid', gap: 14, scrollMarginTop: 80 }}>
        <div>
          <h2 className="db-h2">Letters to tenants</h2>
          <div className="db-sub">Added to rent reminders, welcome letters and notices, so tenants know how to reach you and pay.</div>
        </div>
        <div className="db-field">
          <label className="db-label" htmlFor="s-phone">Your phone</label>
          <input id="s-phone" className="db-input" type="tel" style={{ maxWidth: 240 }} value={db.settings.contactPhone ?? ''} onChange={(e) => updateSettings({ contactPhone: phoneInput(db.settings.contactPhone ?? '', e.target.value) })} placeholder="(316) 555-0100" />
        </div>
        <div className="db-field">
          <label className="db-label" htmlFor="s-payhow">How tenants pay rent</label>
          <textarea id="s-payhow" className="db-input" rows={2} style={{ height: 'auto', paddingTop: 10 }} value={db.settings.payInstructions ?? ''} onChange={(e) => updateSettings({ payInstructions: e.target.value })} placeholder="Zelle to rent@yourmail.com, or a check made out to NJS Properties LLC." />
        </div>
      </div>

      <div className="db-card db-card-pad" style={{ display: 'grid', gap: 12 }}>
        <div>
          <h2 className="db-h2">Payment accounts</h2>
          <div className="db-sub">Where money comes from or goes to. Bank feeds will connect here later.</div>
        </div>
        <div className="db-chips">
          {db.settings.accounts.map((a) => (
            <span key={a} className="db-chip" style={{ cursor: 'default' }}>{a}<button type="button" onClick={() => removeAccount(a)} aria-label={'Remove ' + a} style={{ background: 'none', border: 0, color: 'var(--db-faint)', cursor: 'pointer', padding: 0, display: 'inline-flex' }}><Trash2 size={14} /></button></span>
          ))}
        </div>
        <form onSubmit={(e) => { e.preventDefault(); addAccount() }} style={{ display: 'flex', gap: 8 }}>
          <input className="db-input" value={newAccount} onChange={(e) => setNewAccount(e.target.value)} placeholder={'Add account (e.g. Chase \u2022\u2022 4412)'} aria-label="New account" />
          <button type="submit" className="db-btn" disabled={!newAccount.trim()}><Plus /> Add</button>
        </form>
      </div>

      <div className="db-card db-card-pad" style={{ display: 'grid', gap: 12 }}>
        <div>
          <h2 className="db-h2">Your data</h2>
          <div className="db-sub db-num">{db.properties.length} properties &middot; {db.transactions.length} transactions &middot; {(bytes / 1024).toFixed(1)} KB{stored && stored.count > 0 ? <> &middot; {stored.count} receipts and photos ({fmtSize(stored.bytes)})</> : null} in this browser.</div>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <button type="button" className="db-btn" onClick={() => void exportBackup()} disabled={!hasData}><Download /> Export backup</button>
          <button type="button" className="db-btn" onClick={() => fileRef.current?.click()}><Upload /> Import backup</button>
          <input ref={fileRef} type="file" accept="application/json,.json" style={{ display: 'none' }} onChange={(e) => { const f = e.target.files?.[0]; if (f) void onImport(f) }} />
        </div>
        <div className="db-help">Export before switching devices or clearing browser data. Import replaces everything here with the file. Receipts and photos are included in the backup.</div>
        <hr style={{ border: 0, borderTop: '1px solid var(--db-line)', margin: '4px 0' }} />
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {!confirmSample ? (
            <button type="button" className="db-btn" onClick={() => (hasData ? setConfirmSample(true) : (loadSample(), toast('Sample portfolio loaded')))}><Sparkles /> Load sample portfolio</button>
          ) : (
            <button type="button" className="db-btn db-btn-danger" onClick={() => { loadSample(); setConfirmSample(false); toast('Sample portfolio loaded') }}>Replace my data with the sample?</button>
          )}
          {!confirmReset ? (
            <button type="button" className="db-btn db-btn-ghost" onClick={() => setConfirmReset(true)} disabled={!hasData}><RotateCcw /> Erase everything</button>
          ) : (
            <button type="button" className="db-btn db-btn-danger" onClick={() => { resetDB(); void clearFiles(); setConfirmReset(false); toast('All data erased') }}>Yes, erase all {db.transactions.length} transactions</button>
          )}
        </div>
      </div>

      <div className="db-card db-card-pad" style={{ display: 'grid', gap: 10 }}>
        <h2 className="db-h2">What&rsquo;s next</h2>
        <div style={{ display: 'grid', gap: 8 }}>
          <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}><Smartphone size={18} className="db-brandc" style={{ marginTop: 2, flex: 'none' }} /><div><b>iPhone app</b><div className="db-sub">Snap a receipt at Home Depot, tag the property, done.</div></div></div>
          <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}><Download size={18} className="db-brandc" style={{ marginTop: 2, flex: 'none' }} /><div><b>Bank import</b><div className="db-sub">Pull transactions from your bank and categorize with one tap per row.</div></div></div>
        </div>
      </div>
    </div>
  )
}

function LateFeeField() {
  const db = useDB()
  const fee = db.settings.lateFee ?? { mode: 'none' as const, value: 0 }
  const [text, setText] = useState(fee.mode === 'flat' ? centsToInput(fee.value) : fee.mode === 'percent' ? String(fee.value) : '')
  const setMode = (mode: LateFee['mode']) => {
    const value = mode === 'flat' ? 5000 : mode === 'percent' ? 5 : 0
    setText(mode === 'flat' ? centsToInput(value) : mode === 'percent' ? String(value) : '')
    updateSettings({ lateFee: { mode, value } })
  }
  const onValue = (v: string) => {
    setText(v)
    const n = fee.mode === 'flat' ? parseMoney(v) : Number(v.replace(/[^\d.]/g, ''))
    if (n !== null && Number.isFinite(n) && n >= 0) updateSettings({ lateFee: { mode: fee.mode, value: fee.mode === 'percent' ? Math.min(n, 100) : n } })
  }
  return (
    <div className="db-field">
      <span className="db-label">Late fee</span>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <div className="db-seg" role="group" aria-label="Late fee">
          <button type="button" aria-pressed={fee.mode === 'none'} onClick={() => setMode('none')}>None</button>
          <button type="button" aria-pressed={fee.mode === 'flat'} onClick={() => setMode('flat')}>Flat $</button>
          <button type="button" aria-pressed={fee.mode === 'percent'} onClick={() => setMode('percent')}>% of rent</button>
        </div>
        {fee.mode !== 'none' && (
          <div style={{ position: 'relative' }}>
            <span style={{ position: 'absolute', top: 11, [fee.mode === 'flat' ? 'left' : 'right']: 12, color: 'var(--db-faint)' }}>{fee.mode === 'flat' ? '$' : '%'}</span>
            <input className="db-input db-num" aria-label="Late fee amount" style={{ maxWidth: 120, paddingLeft: fee.mode === 'flat' ? 26 : 12 }} inputMode="decimal" value={text} onChange={(e) => onValue(e.target.value)} />
          </div>
        )}
      </div>
      <div className="db-help" style={{ marginTop: 6 }}>
        {fee.mode === 'none' ? 'No fee. Late rent is still flagged on Today.' : 'Added once to the month’s rent when it isn’t paid in full by the end of the grace period. You can waive it from Today.'}
      </div>
    </div>
  )
}
