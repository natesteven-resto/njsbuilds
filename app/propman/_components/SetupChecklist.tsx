'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { Check, ChevronRight, X } from 'lucide-react'
import { missingSetup } from '../_lib/depreciation'
import type { DB } from '../_lib/types'

// The getting-started list on Today. Each step ticks itself off; the card goes away when all are done.
const HIDE_KEY = 'propman.setupHidden'

interface Step { label: string; hint: string; done: boolean; href: string }

export function setupSteps(db: DB): Step[] {
  const props = db.properties.filter((p) => !p.archived)
  const needsDep = props.find((p) => missingSetup(p).length > 0)
  return [
    { label: 'Add your properties', hint: 'Address, units and rent.', done: props.length > 0, href: '/propman/properties' },
    { label: 'Add your tenants', hint: 'Who lives where, their rent and lease dates.', done: db.tenants.length > 0, href: '/propman/tenants' },
    { label: 'Bring in your money', hint: 'Drop in a bank download or your manager’s statement.', done: db.transactions.length > 0, href: '/propman/import' },
    { label: 'Set up depreciation', hint: needsDep ? `${needsDep.name} needs its price and land value. Often your biggest tax deduction.` : 'Often your biggest tax deduction.', done: !needsDep, href: needsDep ? '/propman/properties/' + needsDep.id + '#depreciation' : '/propman/properties' },
  ]
}

export function SetupChecklist({ db }: { db: DB }) {
  const [hidden, setHidden] = useState(true)
  useEffect(() => { setHidden(localStorage.getItem(HIDE_KEY) === '1') }, [])
  const steps = setupSteps(db)
  const left = steps.filter((s) => !s.done).length
  if (hidden || left === 0) return null
  const next = steps.find((s) => !s.done)

  return (
    <section className="db-card db-card-pad" style={{ display: 'grid', gap: 10, borderColor: 'rgba(240,180,41,0.35)' }}>
      <div className="db-card-head" style={{ margin: 0 }}>
        <div>
          <h2 className="db-h2">Get set up</h2>
          <div className="db-sub">{steps.length - left} of {steps.length} done</div>
        </div>
        <button type="button" className="db-btn db-btn-ghost db-btn-sm" aria-label="Hide setup list" onClick={() => { localStorage.setItem(HIDE_KEY, '1'); setHidden(true) }}><X /> Hide</button>
      </div>
      <div className="db-progress"><div style={{ width: ((steps.length - left) / steps.length) * 100 + '%' }} /></div>
      <div style={{ display: 'grid', gap: 2 }}>
        {steps.map((s) => (
          <Link key={s.label} href={s.href} className="db-li" style={{ opacity: s.done ? 0.55 : 1 }}>
            <span className="db-avatar" style={{ width: 26, height: 26, flex: 'none', background: s.done ? 'var(--db-income)' : 'var(--db-bg2)', border: s.done ? 0 : '1px solid var(--db-line2)' }}>
              {s.done ? <Check size={15} /> : null}
            </span>
            <span className="db-li-main">
              <span className="db-li-title" style={{ display: 'block', textDecoration: s.done ? 'line-through' : undefined }}>{s.label}</span>
              {!s.done && <span className="db-li-sub" style={{ display: 'block', fontWeight: s === next ? 600 : undefined }}>{s.hint}</span>}
            </span>
            {!s.done && <ChevronRight size={16} className="db-faint" style={{ flex: 'none' }} />}
          </Link>
        ))}
      </div>
    </section>
  )
}
