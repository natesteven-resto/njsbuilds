'use client'

import { useState } from 'react'
import { BellRing, DoorOpen, Plus, Sparkles, Users, Wallet, Wrench } from 'lucide-react'
import { loadSample } from '../_lib/store'
import { PropertyForm } from './PropertyForm'

export function EmptyState() {
  const [adding, setAdding] = useState(false)
  return (
    <div className="db-hero">
      <div className="db-hero-mark"><DoorOpen /></div>
      <h1 className="db-display">Your rentals, handled.</h1>
      <p>Books, tenants, repairs and reminders in one place, so nothing slips. PropMan tells you each morning what needs you, and keeps the rest out of your way.</p>
      <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
        <button type="button" className="db-btn db-btn-primary" style={{ height: 46, paddingInline: 20 }} onClick={() => setAdding(true)}><Plus /> Add your first property</button>
        <button type="button" className="db-btn" style={{ height: 46 }} onClick={() => loadSample()}><Sparkles /> Try it with sample data</button>
      </div>
      <div className="db-features">
        <div className="db-card db-feature"><Wallet className="db-brandc" size={20} /><b>Books by property</b><span>Every dollar gets a door. P&amp;L by property and Schedule E just fall out.</span></div>
        <div className="db-card db-feature"><Users className="db-brandc" size={20} /><b>Tenants &amp; leases</b><span>Contacts, deposits, due dates. Late rent and expiring leases come to you.</span></div>
        <div className="db-card db-feature"><Wrench className="db-brandc" size={20} /><b>Repairs &amp; incidents</b><span>Log it, schedule it, attach the bill. A record for every door.</span></div>
        <div className="db-card db-feature"><BellRing className="db-brandc" size={20} /><b>Reminders</b><span>Filters, smoke detectors, renewals. Set once, it keeps coming back.</span></div>
      </div>
      {adding && <PropertyForm onClose={() => setAdding(false)} />}
    </div>
  )
}
