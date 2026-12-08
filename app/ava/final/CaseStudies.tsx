'use client'

import { useMemo, useState } from 'react'
import { FINAL_SETS, type FinalSubject } from './registry'
import type { CaseStudy, CaseStep } from './types'
import { recordAnswer } from '../progress'
import { shuffle } from '../lib'

const KIND_LABEL: Record<CaseStep['kind'], string> = {
  mc: 'Multiple choice',
  priority: 'Priority',
  sata: 'Select all that apply',
  highlight: 'Highlight the cues',
  matrix: 'Matrix',
}

const CJ_STAGES = ['Recognize cues', 'Analyze cues', 'Prioritize hypotheses', 'Take action', 'Evaluate outcomes', 'Evaluate outcomes']

function sameSet(a: number[], b: number[]) {
  return a.length === b.length && a.every((x) => b.includes(x))
}

export default function CaseStudies({ subject, chapters, chapterNames }: { subject: FinalSubject; chapters: number[]; chapterNames: Record<number, string> }) {
  const cases = useMemo(() => FINAL_SETS[subject].cases.filter((c) => chapters.includes(c.chapter)), [subject, chapters])
  const [active, setActive] = useState<CaseStudy | null>(null)

  if (active) return <CasePlayer key={active.id} c={active} onExit={() => setActive(null)} chapterName={chapterNames[active.chapter]} />

  if (!cases.length) return <p className="text-center text-slate-400">No case studies for these chapters yet.</p>

  return (
    <div className="space-y-3">
      <p className="text-center text-sm text-slate-400">
        Next-Gen NCLEX unfolding cases: read the chart, then work through each clinical judgment step.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        {cases.map((c) => (
          <button
            key={c.id}
            onClick={() => setActive(c)}
            className="rounded-2xl border border-sky-500/30 bg-gradient-to-br from-sky-600/15 to-slate-900 p-4 text-left transition hover:border-sky-400"
          >
            <span className="text-[10px] font-semibold uppercase tracking-wider text-sky-300">
              Ch {c.chapter} · {chapterNames[c.chapter]}
            </span>
            <h4 className="mt-1 font-bold text-white">{c.title}</h4>
            <p className="mt-1 line-clamp-2 text-xs text-slate-400">{c.patient}</p>
            <p className="mt-2 text-[11px] text-slate-500">{c.steps.length} steps</p>
          </button>
        ))}
      </div>
    </div>
  )
}

function CasePlayer({ c, onExit, chapterName }: { c: CaseStudy; onExit: () => void; chapterName?: string }) {
  const [tab, setTab] = useState(0)
  const [stepIdx, setStepIdx] = useState(0)
  const [results, setResults] = useState<boolean[]>([])
  const [submitted, setSubmitted] = useState(false)
  const [single, setSingle] = useState<number | null>(null)
  const [multi, setMulti] = useState<number[]>([])
  const [matrix, setMatrix] = useState<Record<number, number>>({})

  // Shuffle answer order per step so the right answer isn't always in the same spot.
  const orders = useMemo(
    () => c.steps.map((s) => {
      const n = s.kind === 'mc' || s.kind === 'priority' || s.kind === 'sata' ? s.options.length : 0
      return shuffle(Array.from({ length: n }, (_, i) => i))
    }),
    [c],
  )
  const finished = stepIdx >= c.steps.length
  const step = c.steps[stepIdx]

  function reset() {
    setSubmitted(false)
    setSingle(null)
    setMulti([])
    setMatrix({})
  }

  function submit() {
    let ok = false
    if (step.kind === 'mc' || step.kind === 'priority') ok = single === step.answer
    else if (step.kind === 'sata' || step.kind === 'highlight') ok = sameSet(multi, step.answers)
    else if (step.kind === 'matrix') ok = step.rows.every((r, i) => matrix[i] === r.answer)
    recordAnswer(`${c.id}-s${stepIdx}`, ok)
    setResults((r) => [...r, ok])
    setSubmitted(true)
  }

  function next() {
    reset()
    setStepIdx((i) => i + 1)
  }

  const canSubmit =
    step &&
    ((step.kind === 'mc' || step.kind === 'priority') ? single !== null
      : step.kind === 'matrix' ? Object.keys(matrix).length === step.rows.length
      : multi.length > 0)

  const toggle = (i: number) =>
    setMulti((m) => (m.includes(i) ? m.filter((x) => x !== i) : [...m, i]))

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="flex items-center justify-between">
        <button onClick={onExit} className="rounded-xl border border-white/10 px-3 py-2 text-xs font-semibold text-slate-400 hover:bg-white/5">
          ← All cases
        </button>
        <div className="flex gap-1.5">
          {c.steps.map((_, i) => (
            <span
              key={i}
              className={`h-2 w-6 rounded-full ${
                i < results.length ? (results[i] ? 'bg-emerald-400' : 'bg-red-400') : i === stepIdx ? 'bg-sky-400' : 'bg-white/10'
              }`}
            />
          ))}
        </div>
      </div>

      {/* Patient + chart */}
      <div className="rounded-2xl border border-sky-500/30 bg-slate-900/80">
        <div className="border-b border-white/10 p-4">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-sky-300">Ch {c.chapter} · {chapterName}</p>
          <h3 className="mt-0.5 text-lg font-bold text-white">{c.title}</h3>
          <p className="mt-1 text-sm text-slate-300">{c.patient}</p>
        </div>
        <div className="flex gap-1 overflow-x-auto border-b border-white/10 px-3 pt-2">
          {c.chart.map((t, i) => (
            <button
              key={t.tab}
              onClick={() => setTab(i)}
              className={`flex-shrink-0 rounded-t-lg px-3 py-1.5 text-xs font-semibold ${
                tab === i ? 'bg-sky-500/20 text-sky-200' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {t.tab}
            </button>
          ))}
        </div>
        <div className="max-h-56 overflow-y-auto whitespace-pre-line p-4 font-mono text-[13px] leading-relaxed text-slate-200">
          {c.chart[tab]?.content}
        </div>
      </div>

      {finished ? (
        <div className="rounded-2xl border border-white/10 bg-white/5 p-6 text-center">
          <p className="text-sm uppercase tracking-widest text-slate-400">Case complete</p>
          <p className="mt-2 text-5xl font-black text-white">
            {results.filter(Boolean).length}/{results.length}
          </p>
          <p className="mt-1 text-sm text-slate-400">steps fully correct</p>
          <div className="mt-5 flex gap-3">
            <button onClick={() => { reset(); setResults([]); setStepIdx(0); setTab(0) }} className="flex-1 rounded-xl border border-white/10 py-3 text-sm font-semibold text-slate-200 hover:bg-white/5">
              Redo case
            </button>
            <button onClick={onExit} className="flex-1 rounded-xl bg-sky-600 py-3 text-sm font-bold text-white hover:bg-sky-500">
              Next case →
            </button>
          </div>
        </div>
      ) : (
        <div className="rounded-2xl border border-white/10 bg-slate-800/60 p-5">
          <div className="mb-3 flex flex-wrap items-center gap-2 text-[10px] font-bold uppercase tracking-wider">
            <span className="rounded-full bg-sky-500/20 px-2 py-0.5 text-sky-300">Step {stepIdx + 1}: {CJ_STAGES[stepIdx] ?? 'Apply'}</span>
            <span className="rounded-full bg-white/5 px-2 py-0.5 text-slate-400">{KIND_LABEL[step.kind]}</span>
          </div>
          <p className="mb-4 font-semibold leading-relaxed text-white">{step.prompt}</p>

          {(step.kind === 'mc' || step.kind === 'priority') && (
            <div className="space-y-2">
              {orders[stepIdx].map((i) => {
                const o = step.options[i]
                let cls = single === i ? 'border-sky-400 bg-sky-500/15 text-white' : 'border-white/10 bg-white/5 text-slate-200 hover:border-sky-400/50'
                if (submitted) {
                  if (i === step.answer) cls = 'border-emerald-500 bg-emerald-500/15 text-emerald-200'
                  else if (i === single) cls = 'border-red-500 bg-red-500/15 text-red-200'
                  else cls = 'border-white/10 bg-white/5 text-slate-500'
                }
                return (
                  <button key={i} disabled={submitted} onClick={() => setSingle(i)} className={`w-full rounded-xl border px-4 py-3 text-left text-sm transition ${cls}`}>
                    {o}
                  </button>
                )
              })}
            </div>
          )}

          {(step.kind === 'sata' || step.kind === 'highlight') && (
            <div className={step.kind === 'highlight' ? 'flex flex-wrap gap-2' : 'space-y-2'}>
              {(step.kind === 'sata' ? orders[stepIdx] : step.findings.map((_, k) => k)).map((i) => {
                const o = step.kind === 'sata' ? step.options[i] : step.findings[i]
                const on = multi.includes(i)
                const right = step.answers.includes(i)
                let cls = on
                  ? step.kind === 'highlight' ? 'border-yellow-400 bg-yellow-400/25 text-yellow-100' : 'border-sky-400 bg-sky-500/15 text-white'
                  : 'border-white/10 bg-white/5 text-slate-200 hover:border-sky-400/50'
                if (submitted) {
                  if (right && on) cls = 'border-emerald-500 bg-emerald-500/15 text-emerald-200'
                  else if (right) cls = 'border-amber-400 bg-amber-500/10 text-amber-200'
                  else if (on) cls = 'border-red-500 bg-red-500/15 text-red-200'
                  else cls = 'border-white/10 bg-white/5 text-slate-500'
                }
                return (
                  <button
                    key={i}
                    disabled={submitted}
                    onClick={() => toggle(i)}
                    className={`rounded-xl border px-3 py-2 text-left text-sm transition ${step.kind === 'sata' ? 'flex w-full items-start gap-3 px-4 py-3' : ''} ${cls}`}
                  >
                    {step.kind === 'sata' && <span className="mt-0.5">{on ? '☑' : '☐'}</span>}
                    <span>{o}</span>
                    {submitted && right && !on && <span className="ml-2 text-[10px] font-semibold text-amber-300">missed</span>}
                  </button>
                )
              })}
            </div>
          )}

          {step.kind === 'matrix' && (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr>
                    <th className="p-2 text-left text-xs text-slate-400"></th>
                    {step.columns.map((col) => (
                      <th key={col} className="p-2 text-center text-xs font-semibold text-sky-300">{col}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {step.rows.map((r, ri) => (
                    <tr key={ri} className="border-t border-white/5">
                      <td className={`p-2 ${submitted ? (matrix[ri] === r.answer ? 'text-emerald-300' : 'text-red-300') : 'text-slate-200'}`}>{r.text}</td>
                      {step.columns.map((_, ci) => {
                        const on = matrix[ri] === ci
                        const correctCell = submitted && r.answer === ci
                        return (
                          <td key={ci} className="p-2 text-center">
                            <button
                              disabled={submitted}
                              onClick={() => setMatrix((m) => ({ ...m, [ri]: ci }))}
                              className={`h-6 w-6 rounded-full border-2 transition ${
                                correctCell ? 'border-emerald-400 bg-emerald-400/40' : on ? 'border-sky-400 bg-sky-400' : 'border-white/20 hover:border-sky-400'
                              }`}
                              aria-label={step.columns[ci]}
                            />
                          </td>
                        )
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {submitted && (
            <div className={`mt-4 rounded-xl p-4 text-sm leading-relaxed ${results[results.length - 1] ? 'bg-emerald-500/10 text-emerald-50' : 'bg-white/5 text-slate-200'}`}>
              <p className="mb-1 text-xs font-bold uppercase tracking-wider">
                {results[results.length - 1] ? <span className="text-emerald-300">✓ Correct</span> : <span className="text-red-300">✗ Not quite</span>}
              </p>
              {step.rationale}
            </div>
          )}

          {!submitted ? (
            <button disabled={!canSubmit} onClick={submit} className="mt-4 w-full rounded-xl bg-sky-600 py-3 text-sm font-bold text-white transition hover:bg-sky-500 disabled:opacity-40">
              Submit
            </button>
          ) : (
            <button onClick={next} className="mt-4 w-full rounded-xl bg-sky-600 py-3 text-sm font-bold text-white transition hover:bg-sky-500">
              {stepIdx === c.steps.length - 1 ? 'Finish case →' : 'Next step →'}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
