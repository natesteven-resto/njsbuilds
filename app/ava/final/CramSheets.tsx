'use client'

import { Fragment, useState } from 'react'
import { FINAL_SETS, type FinalSubject } from './registry'

function Bold({ text }: { text: string }) {
  const parts = text.split(/\*\*(.+?)\*\*/g)
  return (
    <>
      {parts.map((p, i) => (i % 2 ? <strong key={i} className="font-semibold text-sky-200">{p}</strong> : <Fragment key={i}>{p}</Fragment>))}
    </>
  )
}


export default function CramSheets({ subject, chapters, chapterNames }: { subject: FinalSubject; chapters: number[]; chapterNames: Record<number, string> }) {
  const KEY = subject === 'ha-final' ? 'ava-cram-reviewed' : `ava-cram-reviewed-${subject}`
  const sections = FINAL_SETS[subject].cram.filter((s) => chapters.includes(s.chapter))
  const [open, setOpen] = useState<number | null>(sections[0]?.chapter ?? null)
  // Only rendered after the user opens Cram Sheets (client-side), so reading storage here is safe.
  const [reviewed, setReviewed] = useState<number[]>(() => {
    try { return JSON.parse(localStorage.getItem(KEY) || '[]') } catch { return [] }
  })

  function toggleReviewed(ch: number) {
    setReviewed((r) => {
      const next = r.includes(ch) ? r.filter((x) => x !== ch) : [...r, ch]
      localStorage.setItem(KEY, JSON.stringify(next))
      return next
    })
  }

  if (!sections.length) return <p className="text-center text-slate-400">No cram sheets for these chapters yet.</p>

  const done = sections.filter((s) => reviewed.includes(s.chapter)).length

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between print:hidden">
        <p className="text-sm text-slate-400">
          {done}/{sections.length} chapters reviewed
        </p>
        <button onClick={() => window.print()} className="rounded-xl border border-white/10 px-3 py-2 text-xs font-semibold text-slate-300 hover:bg-white/5">
          🖨️ Print
        </button>
      </div>
      {sections.map((s) => {
        const isOpen = open === s.chapter
        const isDone = reviewed.includes(s.chapter)
        return (
          <div key={s.chapter} className={`rounded-2xl border ${isDone ? 'border-emerald-500/30' : 'border-white/10'} bg-white/5 print:border-black print:bg-white print:text-black`}>
            <button onClick={() => setOpen(isOpen ? null : s.chapter)} className="flex w-full items-center gap-3 p-4 text-left">
              <span className="text-xs font-bold text-sky-300">Ch {s.chapter}</span>
              <span className="flex-1 font-semibold text-white print:text-black">{chapterNames[s.chapter]}</span>
              {isDone && <span className="text-xs text-emerald-300">✓ reviewed</span>}
              <span className="text-slate-500 print:hidden">{isOpen ? '▾' : '▸'}</span>
            </button>
            <div className={`${isOpen ? 'block' : 'hidden'} border-t border-white/10 px-4 pb-4 pt-3 print:block`}>
              <ul className="space-y-1.5 text-sm leading-relaxed text-slate-200 print:text-black">
                {s.facts.map((f, i) => (
                  <li key={i} className="flex gap-2">
                    <span className="text-sky-400">•</span>
                    <span><Bold text={f} /></span>
                  </li>
                ))}
              </ul>
              {s.mnemonics && s.mnemonics.length > 0 && (
                <div className="mt-3 space-y-1.5">
                  {s.mnemonics.map((m) => (
                    <div key={m.name} className="rounded-xl bg-fuchsia-500/10 px-3 py-2 text-sm">
                      <span className="font-bold text-fuchsia-300">🧠 {m.name}:</span> <span className="text-slate-200 print:text-black">{m.meaning}</span>
                    </div>
                  ))}
                </div>
              )}
              <button
                onClick={() => toggleReviewed(s.chapter)}
                className={`mt-3 rounded-lg px-3 py-1.5 text-xs font-semibold print:hidden ${isDone ? 'bg-emerald-500/20 text-emerald-200' : 'bg-white/10 text-slate-300 hover:bg-white/15'}`}
              >
                {isDone ? '✓ Reviewed' : 'Mark as reviewed'}
              </button>
            </div>
          </div>
        )
      })}
    </div>
  )
}
