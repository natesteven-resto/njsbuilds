'use client'

import { useMemo, useState } from 'react'
import { Check, Hammer, Home, Pencil } from 'lucide-react'
import { buildingBasis, depreciationFor, inService, lifeFor, missingSetup } from '../_lib/depreciation'
import { fmtDate, today } from '../_lib/dates'
import { centsToInput, fmtMoney, parseMoney } from '../_lib/money'
import { updateProperty, useDB } from '../_lib/store'
import type { Property } from '../_lib/types'
import { Modal } from './Modal'
import { useUI } from './ui'

export function DepreciationCard({ property }: { property: Property }) {
  const db = useDB()
  const [editing, setEditing] = useState(false)
  const year = parseInt(today().slice(0, 4), 10)
  const dep = useMemo(() => depreciationFor(db, property, year), [db, property, year])
  const life = lifeFor(property)
  if (life === 0) return null
  const missing = missingSetup(property)
  const left = dep.assets.reduce((s, a) => s + a.left, 0)

  return (
    <div id="depreciation" className="db-card db-card-pad" style={{ display: 'grid', gap: 12, scrollMarginTop: 80 }}>
      <div className="db-card-head" style={{ margin: 0 }}>
        <h2 className="db-h2">Depreciation</h2>
        <button type="button" className={'db-btn db-btn-sm' + (missing.length ? ' db-btn-primary' : '')} onClick={() => setEditing(true)}>
          {missing.length ? 'Set up' : <><Pencil /> Edit</>}
        </button>
      </div>

      {missing.length > 0 ? (
        <div className="db-faint" style={{ fontSize: 14 }}>
          The building wears out on paper over {life} years, and you get to deduct a slice every year — often the biggest
          deduction a landlord has. Add the {missing.join(', ')} and PropMan works it out for your Schedule E.
        </div>
      ) : (
        <>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
            <span className="db-kpi-value db-num db-income" style={{ fontSize: 26 }}>{fmtMoney(dep.total, { cents: false })}</span>
            <span className="db-sub">write-off for {year} &middot; Schedule E line 18</span>
          </div>
          <div style={{ display: 'grid', gap: 6, fontSize: 13 }}>
            {dep.assets.map((a) => (
              <div key={a.id} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                {a.kind === 'building' ? <Home size={14} className="db-faint" style={{ flex: 'none' }} /> : <Hammer size={14} className="db-faint" style={{ flex: 'none' }} />}
                <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {a.label} <span className="db-faint db-num">&middot; {fmtMoney(a.basis, { cents: false })} from {fmtDate(a.start, { year: true })}</span>
                </span>
                <span className="db-num">{fmtMoney(a.amount, { cents: false })}</span>
              </div>
            ))}
          </div>
          <div className="db-help">
            {fmtMoney(dep.accumulated, { cents: false })} written off through {year}, {fmtMoney(left, { cents: false })} still to go.
            Capital improvements you record are added here automatically. When you sell, the amount written off is taxed back, so keep this record.
          </div>
        </>
      )}

      {editing && <DepreciationForm property={property} onClose={() => setEditing(false)} />}
    </div>
  )
}

function DepreciationForm({ property, onClose }: { property: Property; onClose: () => void }) {
  const { toast } = useUI()
  const [price, setPrice] = useState(property.purchasePrice ? centsToInput(property.purchasePrice) : '')
  const [bought, setBought] = useState(property.purchaseDate ?? '')
  const [closing, setClosing] = useState(property.closingCosts ? centsToInput(property.closingCosts) : '')
  const [land, setLand] = useState(property.landValue !== undefined ? centsToInput(property.landValue) : '')
  const [rented, setRented] = useState(property.inServiceDate ?? '')
  const [countyLand, setCountyLand] = useState('')
  const [countyTotal, setCountyTotal] = useState('')
  const [helper, setHelper] = useState(false)
  const [error, setError] = useState('')

  const p = parseMoney(price) ?? 0
  const cl = parseMoney(countyLand) ?? 0
  const ct = parseMoney(countyTotal) ?? 0
  const share = ct > 0 && cl >= 0 && cl < ct ? cl / ct : null

  const preview: Property = {
    ...property, purchasePrice: p || undefined, purchaseDate: bought || undefined, closingCosts: parseMoney(closing) ?? undefined,
    landValue: land.trim() === '' ? undefined : parseMoney(land) ?? undefined, inServiceDate: rented || undefined,
  }
  const basis = buildingBasis(preview)
  const life = lifeFor(property)
  const yearly = Math.round(basis / life)

  const save = () => {
    const lv = parseMoney(land)
    const cc = closing.trim() ? parseMoney(closing) : 0
    if (!p || p <= 0) return setError('Enter what you paid for the property.')
    if (!bought) return setError('Enter the date you bought it.')
    if (lv === null || lv < 0) return setError('Enter the land value. Use the county’s numbers below if you’re not sure.')
    if (lv >= p) return setError('The land can’t be worth more than the whole property.')
    if (cc === null || cc < 0) return setError('Closing costs don’t look right.')
    if (rented && rented < bought) return setError('It can’t be rented before you bought it.')
    updateProperty(property.id, { purchasePrice: p, purchaseDate: bought, landValue: lv, closingCosts: cc || undefined, inServiceDate: rented && rented !== bought ? rented : undefined })
    toast('Depreciation set up')
    onClose()
  }

  return (
    <Modal title={'Depreciation · ' + property.name} onClose={onClose}>
      <form className="db-form" onSubmit={(e) => { e.preventDefault(); save() }}>
        <div className="db-sub">All of this is on your closing statement (the settlement or &ldquo;ALTA&rdquo; statement from the title company).</div>
        <div className="db-grid2 db-stack">
          <div className="db-field">
            <label className="db-label" htmlFor="dp-price">Price you paid</label>
            <input id="dp-price" data-autofocus className="db-input db-num" inputMode="decimal" placeholder="160,000" value={price} onChange={(e) => setPrice(e.target.value)} />
          </div>
          <div className="db-field">
            <label className="db-label" htmlFor="dp-bought">Date you bought it</label>
            <input id="dp-bought" type="date" className="db-input" value={bought} onChange={(e) => setBought(e.target.value)} />
          </div>
          <div className="db-field">
            <label className="db-label" htmlFor="dp-closing">Closing costs <span className="db-faint">(optional)</span></label>
            <input id="dp-closing" className="db-input db-num" inputMode="decimal" placeholder="0.00" value={closing} onChange={(e) => setClosing(e.target.value)} />
            <div className="db-help">Title insurance, recording, survey, transfer taxes. Not loan fees or points.</div>
          </div>
          <div className="db-field">
            <label className="db-label" htmlFor="dp-rented">First rented <span className="db-faint">(if later)</span></label>
            <input id="dp-rented" type="date" className="db-input" value={rented} onChange={(e) => setRented(e.target.value)} />
            <div className="db-help">When it was first rented or listed for rent. Leave empty if that was right away.</div>
          </div>
        </div>
        <div className="db-field">
          <label className="db-label" htmlFor="dp-land">Land value</label>
          <input id="dp-land" className="db-input db-num" inputMode="decimal" placeholder="0.00" value={land} onChange={(e) => setLand(e.target.value)} />
          <div className="db-help">
            Land never wears out, so its share of the price isn&rsquo;t written off.{' '}
            {!helper && <button type="button" className="db-link" onClick={() => setHelper(true)} style={{ background: 'none', border: 0, padding: 0, color: 'var(--db-brand)', cursor: 'pointer', font: 'inherit', textDecoration: 'underline' }}>Work it out from the county&rsquo;s numbers</button>}
          </div>
        </div>
        {helper && (
          <div className="db-card" style={{ padding: 12, display: 'grid', gap: 10, background: 'var(--db-bg2)' }}>
            <div className="db-help" style={{ margin: 0 }}>
              Look up the property on your county appraiser&rsquo;s website (for Wichita, the Sedgwick County appraiser). It shows the appraised
              land value and the total. PropMan uses the same land share of what you paid.
            </div>
            <div className="db-grid2 db-stack">
              <div className="db-field">
                <label className="db-label" htmlFor="dp-cl">County: land</label>
                <input id="dp-cl" className="db-input db-num" inputMode="decimal" placeholder="20,000" value={countyLand} onChange={(e) => setCountyLand(e.target.value)} />
              </div>
              <div className="db-field">
                <label className="db-label" htmlFor="dp-ct">County: total</label>
                <input id="dp-ct" className="db-input db-num" inputMode="decimal" placeholder="150,000" value={countyTotal} onChange={(e) => setCountyTotal(e.target.value)} />
              </div>
            </div>
            {share !== null && p > 0 && (
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <span className="db-num" style={{ fontSize: 14 }}>Land is {(share * 100).toFixed(1)}% → {fmtMoney(Math.round(p * share), { cents: false })}</span>
                <button type="button" className="db-btn db-btn-sm" onClick={() => { setLand(centsToInput(Math.round(p * share))); setHelper(false) }}><Check /> Use it</button>
              </div>
            )}
            {share !== null && !p && <div className="db-help" style={{ margin: 0 }}>Enter the price you paid above first.</div>}
          </div>
        )}
        {basis > 0 && land.trim() !== '' && (
          <div className="db-help db-num" style={{ fontSize: 14 }}>
            Written off: {fmtMoney(basis, { cents: false })} over {life} years, about <b>{fmtMoney(yearly, { cents: false })} a year</b>
            {inService(preview) ? ' starting ' + fmtDate(inService(preview)!, { year: true }) : ''}.
          </div>
        )}
        {error && <div className="db-error" role="alert">{error}</div>}
        <button type="submit" className="db-btn db-btn-primary" style={{ height: 44 }}><Check /> Save</button>
      </form>
    </Modal>
  )
}
