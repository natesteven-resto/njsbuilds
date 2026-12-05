'use client'

import { useMemo, useState } from 'react'
import { Check, ChevronLeft, ChevronRight, Pencil, Plus, Trash2 } from 'lucide-react'
import { EmptyState } from '../../_components/EmptyState'
import { Modal } from '../../_components/Modal'
import { SectionTabs } from '../../_components/SectionTabs'
import { useUI } from '../../_components/ui'
import { addMonths, fmtDate, monthLabel, today } from '../../_lib/dates'
import { buildMonth, forecastSources, type Day, type Source } from '../../_lib/forecast'
import { centsToInput, fmtMoney, fmtMoneyShort, parseMoney } from '../../_lib/money'
import { uid, updateSettings, useDB, useHydrated } from '../../_lib/store'
import type { DB, ForecastItem, ForecastSettings } from '../../_lib/types'

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const KIND_LABEL: Record<Source['kind'], string> = { rent: 'Rent', payout: 'Manager payout', loan: 'Mortgage', bill: 'Repeating bill', yearly: 'Yearly bill', item: 'Added by you' }

function settingsOf(db: DB): ForecastSettings {
  return db.settings.forecast ?? { startBalance: 0, startDate: '', items: [], hidden: [] }
}
const saveForecast = (db: DB, patch: Partial<ForecastSettings>) => updateSettings({ forecast: { ...settingsOf(db), ...patch } })

export default function CashFlowPage() {
  const db = useDB()
  const hydrated = useHydrated()
  const on = today()
  const [month, setMonth] = useState(on.slice(0, 7))
  const [openDay, setOpenDay] = useState<string | null>(null)
  const [editingStart, setEditingStart] = useState(false)
  const [adding, setAdding] = useState<ForecastItem | 'new' | null>(null)

  const view = useMemo(() => buildMonth(db, month, on), [db, month, on])
  const sources = useMemo(() => forecastSources(db, on), [db, on])
  const props = useMemo(() => new Map(db.properties.map((p) => [p.id, p])), [db.properties])

  if (!hydrated) return <div className="db-skel" style={{ height: 300 }} />
  if (!db.properties.some((p) => !p.archived)) return <EmptyState />

  const f = settingsOf(db)
  const lead = new Date(month + '-01T12:00:00').getDay()
  const day = openDay ? view.days.find((d) => d.date === openDay) : null
  const isPast = month < on.slice(0, 7)

  return (
    <div className="db-page" style={{ gap: 14 }}>
      <SectionTabs group="money" />
      <div className="db-head">
        <div>
          <h1 className="db-h1 db-display">Cash flow</h1>
          <div className="db-sub">Your rental bank balance day by day: what&rsquo;s happened, and what&rsquo;s coming.</div>
        </div>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <button type="button" className="db-btn db-btn-sm" aria-label="Previous month" onClick={() => setMonth(addMonths(month + '-01', -1).slice(0, 7))}><ChevronLeft /></button>
          <b style={{ minWidth: 120, textAlign: 'center' }}>{monthLabel(month, { year: true })}</b>
          <button type="button" className="db-btn db-btn-sm" aria-label="Next month" onClick={() => setMonth(addMonths(month + '-01', 1).slice(0, 7))}><ChevronRight /></button>
          {month !== on.slice(0, 7) && <button type="button" className="db-btn db-btn-ghost db-btn-sm" onClick={() => setMonth(on.slice(0, 7))}>Today</button>}
        </div>
      </div>

      {!view.hasStart || editingStart ? (
        <StartBalance db={db} onDone={() => setEditingStart(false)} first={!view.hasStart} />
      ) : (
        <div className="db-faint" style={{ fontSize: 13 }}>
          Counting from {fmtMoney(f.startBalance)} in the bank on {fmtDate(f.startDate, { year: true })}.{' '}
          <button type="button" className="db-linkbtn" onClick={() => setEditingStart(true)}>Update balance</button>
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 10 }}>
        <Kpi label="Start of month" value={view.opening} />
        <div className="db-card db-kpi"><span className="db-kpi-label">Money in</span><span className="db-kpi-value db-num db-income">{fmtMoney(view.moneyIn, { cents: false })}</span></div>
        <div className="db-card db-kpi"><span className="db-kpi-label">Money out</span><span className="db-kpi-value db-num db-expense">{fmtMoney(view.moneyOut, { cents: false })}</span></div>
        <Kpi label="End of month" value={view.closing} />
        {view.low && !isPast && (
          <div className="db-card db-kpi" style={view.low.balance < 0 ? { borderColor: 'var(--db-expense)' } : undefined}>
            <span className="db-kpi-label">Lowest point</span>
            <span className={'db-kpi-value db-num' + (view.low.balance < 0 ? ' db-expense' : '')}>{fmtMoney(view.low.balance, { cents: false })}</span>
            <span className="db-kpi-foot">{fmtDate(view.low.date)}</span>
          </div>
        )}
      </div>

      <div className="db-card db-cal">
        {WEEKDAYS.map((w) => <div key={w} className="db-cal-wd">{w}</div>)}
        {Array.from({ length: lead }, (_, i) => <div key={'x' + i} className="db-cal-blank" />)}
        {view.days.map((d) => <DayCell key={d.date} d={d} on={on} onOpen={() => setOpenDay(d.date)} />)}
        {Array.from({ length: (7 - ((lead + view.days.length) % 7)) % 7 }, (_, i) => <div key={'y' + i} className="db-cal-blank" />)}
      </div>
      <div className="db-faint" style={{ fontSize: 12, display: 'flex', gap: 14, flexWrap: 'wrap' }}>
        <span><i className="db-cal-dot" /> In your books</span>
        <span><i className="db-cal-dot db-cal-dot-exp" /> Expected</span>
        <span>The number at the bottom of each day is your balance that night.</span>
      </div>

      <div className="db-card db-card-pad" style={{ display: 'grid', gap: 10 }}>
        <div className="db-card-head" style={{ margin: 0 }}>
          <div>
            <h2 className="db-h2">What repeats</h2>
            <div className="db-sub">Worked out from your tenants, loans, manager statements and bank history. Switch off anything that&rsquo;s wrong.</div>
          </div>
          <button type="button" className="db-btn db-btn-sm db-btn-primary" onClick={() => setAdding('new')}><Plus /> Add</button>
        </div>
        {sources.length === 0 ? (
          <div className="db-faint" style={{ fontSize: 14 }}>Nothing yet. Add your tenants and loans, or bring in a few months of bank history, and the regular bills show up here.</div>
        ) : (
          <div style={{ display: 'grid', gap: 2 }}>
            {sources.map((s) => {
              const p = s.propertyId ? props.get(s.propertyId) : undefined
              const own = s.kind === 'item' ? f.items.find((i) => 'item:' + i.id === s.key) : undefined
              return (
                <div key={s.key} className="db-li" style={{ cursor: 'default', opacity: s.hidden ? 0.5 : 1 }}>
                  {p ? <span className="db-dot" style={{ background: p.color, flex: 'none' }} /> : <span style={{ width: 8, flex: 'none' }} />}
                  <span className="db-li-main">
                    <span className="db-li-title" style={{ display: 'block', textDecoration: s.hidden ? 'line-through' : undefined }}>{s.label}</span>
                    <span className="db-li-sub" style={{ display: 'block' }}>{KIND_LABEL[s.kind]} &middot; {s.when}</span>
                  </span>
                  <span className={'db-num ' + (s.amount > 0 ? 'db-income' : 'db-expense')} style={{ fontWeight: 650 }}>{fmtMoney(s.amount, { cents: false, sign: true })}</span>
                  {own ? (
                    <button type="button" className="db-btn db-btn-ghost db-btn-sm" aria-label={'Edit ' + s.label} onClick={() => setAdding(own)}><Pencil /></button>
                  ) : (
                    <label className="db-switch" title={s.hidden ? 'Off' : 'On'}>
                      <input type="checkbox" checked={!s.hidden} aria-label={'Count ' + s.label} onChange={(e) => saveForecast(db, { hidden: e.target.checked ? f.hidden.filter((k) => k !== s.key) : [...f.hidden, s.key] })} />
                      <span />
                    </label>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>

      {day && <DaySheet db={db} d={day} onClose={() => setOpenDay(null)} onAdd={(date) => { setOpenDay(null); setAdding({ id: '', label: '', kind: 'expense', amount: 0, repeat: 'once', date }) }} />}
      {adding && <ItemForm db={db} edit={adding === 'new' ? undefined : adding} onClose={() => setAdding(null)} />}
    </div>
  )
}

function Kpi({ label, value }: { label: string; value: number | null }) {
  return (
    <div className="db-card db-kpi">
      <span className="db-kpi-label">{label}</span>
      <span className={'db-kpi-value db-num' + (value !== null && value < 0 ? ' db-expense' : '')}>{value === null ? '—' : fmtMoney(value, { cents: false })}</span>
    </div>
  )
}

function DayCell({ d, on, onOpen }: { d: Day; on: string; onOpen: () => void }) {
  const n = parseInt(d.date.slice(8), 10)
  const shown = d.entries.slice(0, 3)
  return (
    <button type="button" className="db-cal-day" data-today={d.date === on || undefined} data-past={d.date < on || undefined} onClick={onOpen} aria-label={fmtDate(d.date) + (d.entries.length ? ', ' + d.entries.length + ' items' : '')}>
      <span className="db-cal-n">{n}</span>
      <span className="db-cal-items">
        {shown.map((e) => (
          <span key={e.key + (e.txId ?? '')} className={'db-cal-item' + (e.projected ? ' db-cal-proj' : '')}>
            <span className="db-cal-label">{e.label}</span>
            <span className={'db-num ' + (e.amount > 0 ? 'db-income' : 'db-expense')}>{fmtMoneyShort(e.amount)}</span>
          </span>
        ))}
        {d.entries.length > 3 && <span className="db-cal-more">+{d.entries.length - 3} more</span>}
        {d.entries.length > 0 && <span className="db-cal-dots" aria-hidden>{d.entries.slice(0, 4).map((e, i) => <i key={i} className={'db-cal-dot' + (e.projected ? ' db-cal-dot-exp' : '') + (e.amount > 0 ? ' db-cal-dot-in' : '')} />)}</span>}
      </span>
      {d.balance !== null && <span className={'db-cal-bal db-num' + (d.balance < 0 ? ' db-expense' : '')}>{fmtMoneyShort(d.balance)}</span>}
    </button>
  )
}

function DaySheet({ db, d, onClose, onAdd }: { db: DB; d: Day; onClose: () => void; onAdd: (date: string) => void }) {
  const f = settingsOf(db)
  return (
    <Modal title={fmtDate(d.date, { year: true })} onClose={onClose}>
      <div style={{ display: 'grid', gap: 10 }}>
        {d.entries.length === 0 ? <div className="db-faint">Nothing on this day.</div> : (
          <div style={{ display: 'grid', gap: 2 }}>
            {d.entries.map((e) => (
              <div key={e.key + (e.txId ?? '')} className="db-li" style={{ cursor: 'default' }}>
                <span className="db-li-main">
                  <span className="db-li-title" style={{ display: 'block' }}>{e.label}</span>
                  <span className="db-li-sub" style={{ display: 'block' }}>{e.projected ? 'Expected' : 'In your books'}</span>
                </span>
                <span className={'db-num ' + (e.amount > 0 ? 'db-income' : 'db-expense')} style={{ fontWeight: 650 }}>{fmtMoney(e.amount, { sign: true })}</span>
                {e.projected && !e.key.startsWith('item:') && (
                  <button type="button" className="db-btn db-btn-ghost db-btn-sm" onClick={() => saveForecast(db, { hidden: [...f.hidden, e.key] })}>Turn off</button>
                )}
              </div>
            ))}
          </div>
        )}
        {d.balance !== null && <div className="db-sub">Balance that night: <b className={'db-num' + (d.balance < 0 ? ' db-expense' : '')}>{fmtMoney(d.balance)}</b></div>}
        <button type="button" className="db-btn" onClick={() => onAdd(d.date)}><Plus /> Add something on this day</button>
      </div>
    </Modal>
  )
}

function StartBalance({ db, onDone, first }: { db: DB; onDone: () => void; first: boolean }) {
  const f = settingsOf(db)
  const [amount, setAmount] = useState(first ? '' : centsToInput(f.startBalance))
  const [error, setError] = useState('')
  const { toast } = useUI()
  const save = () => {
    const c = parseMoney(amount)
    if (c === null) return setError('Enter the balance, like 4,250.00')
    saveForecast(db, { startBalance: c, startDate: today() })
    toast('Balance saved')
    onDone()
  }
  return (
    <form className="db-card db-card-pad" style={{ display: 'grid', gap: 10, borderColor: 'rgba(240,180,41,0.35)' }} onSubmit={(e) => { e.preventDefault(); save() }}>
      <div>
        <b>How much is in your rental bank account today?</b>
        <div className="db-sub">Check your bank app. PropMan counts forward from there. Update it any time it drifts.</div>
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <input className="db-input db-num" inputMode="decimal" placeholder="4,250.00" value={amount} onChange={(e) => setAmount(e.target.value)} style={{ maxWidth: 200 }} data-autofocus />
        <button type="submit" className="db-btn db-btn-primary"><Check /> Save</button>
        {!first && <button type="button" className="db-btn db-btn-ghost" onClick={onDone}>Cancel</button>}
      </div>
      {error && <div className="db-error" role="alert">{error}</div>}
    </form>
  )
}

function ItemForm({ db, edit, onClose }: { db: DB; edit?: ForecastItem; onClose: () => void }) {
  const f = settingsOf(db)
  const { toast } = useUI()
  const existing = edit?.id ? edit : undefined
  const [label, setLabel] = useState(edit?.label ?? '')
  const [kind, setKind] = useState<ForecastItem['kind']>(edit?.kind ?? 'expense')
  const [amount, setAmount] = useState(edit?.amount ? centsToInput(edit.amount) : '')
  const [repeat, setRepeat] = useState<ForecastItem['repeat']>(edit?.repeat ?? 'monthly')
  const [date, setDate] = useState(edit?.date ?? today())
  const [propertyId, setPropertyId] = useState(edit?.propertyId ?? '')
  const [error, setError] = useState('')

  const save = () => {
    const c = parseMoney(amount)
    if (!label.trim()) return setError('Give it a name, like “Home insurance”.')
    if (!c || c <= 0) return setError('Enter the amount.')
    if (!date) return setError('Pick a date.')
    const item: ForecastItem = { id: existing?.id ?? uid(), label: label.trim(), kind, amount: c, repeat, date, propertyId: propertyId || undefined }
    saveForecast(db, { items: existing ? f.items.map((i) => (i.id === item.id ? item : i)) : [...f.items, item] })
    toast(existing ? 'Saved' : 'Added')
    onClose()
  }
  const remove = () => {
    if (!existing) return
    saveForecast(db, { items: f.items.filter((i) => i.id !== existing.id) })
    toast('Removed')
    onClose()
  }

  return (
    <Modal title={existing ? 'Edit' : 'Add to the calendar'} onClose={onClose}>
      <form className="db-form" onSubmit={(e) => { e.preventDefault(); save() }}>
        <div className="db-seg" role="group" aria-label="Money in or out" style={{ justifySelf: 'start' }}>
          <button type="button" aria-pressed={kind === 'expense'} onClick={() => setKind('expense')}>Money out</button>
          <button type="button" aria-pressed={kind === 'income'} onClick={() => setKind('income')}>Money in</button>
        </div>
        <div className="db-field">
          <label className="db-label" htmlFor="fc-label">What is it?</label>
          <input id="fc-label" className="db-input" placeholder="Home insurance, property tax, HOA…" value={label} onChange={(e) => setLabel(e.target.value)} data-autofocus />
        </div>
        <div className="db-grid2 db-stack">
          <div className="db-field">
            <label className="db-label" htmlFor="fc-amt">Amount</label>
            <input id="fc-amt" className="db-input db-num" inputMode="decimal" placeholder="0.00" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </div>
          <div className="db-field">
            <label className="db-label" htmlFor="fc-rep">How often</label>
            <select id="fc-rep" className="db-select" value={repeat} onChange={(e) => setRepeat(e.target.value as ForecastItem['repeat'])}>
              <option value="monthly">Every month</option>
              <option value="yearly">Every year</option>
              <option value="once">Just once</option>
            </select>
          </div>
          <div className="db-field">
            <label className="db-label" htmlFor="fc-date">{repeat === 'once' ? 'Date' : 'Next date'}</label>
            <input id="fc-date" type="date" className="db-input" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div className="db-field">
            <label className="db-label" htmlFor="fc-prop">Property <span className="db-faint">(optional)</span></label>
            <select id="fc-prop" className="db-select" value={propertyId} onChange={(e) => setPropertyId(e.target.value)}>
              <option value="">—</option>
              {db.properties.filter((p) => !p.archived).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>
        </div>
        {error && <div className="db-error" role="alert">{error}</div>}
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="submit" className="db-btn db-btn-primary" style={{ flex: 1, height: 44 }}><Check /> Save</button>
          {existing && <button type="button" className="db-btn db-btn-ghost" onClick={remove} aria-label="Remove"><Trash2 /></button>}
        </div>
      </form>
    </Modal>
  )
}
