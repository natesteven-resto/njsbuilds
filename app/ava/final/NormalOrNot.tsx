'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { FINAL_SETS, type FinalSubject } from './registry'
import { shuffle } from '../lib'
import { getBest, setBest } from '../progress'

const LIVES = 3

export default function NormalOrNot({ subject, chapters }: { subject: FinalSubject; chapters: number[] }) {
  const bestKey = subject === 'ha-final' ? 'normal-or-not' : `normal-or-not-${subject}`
  const [seed, setSeed] = useState(0)
  const deck = useMemo(
    () => shuffle(FINAL_SETS[subject].findings.filter((f) => chapters.includes(f.chapter))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [subject, chapters, seed],
  )
  const [i, setI] = useState(0)
  const [lives, setLives] = useState(LIVES)
  const [score, setScore] = useState(0)
  const [streak, setStreak] = useState(0)
  const [feedback, setFeedback] = useState<null | { ok: boolean }>(null)
  const [best, setBestState] = useState(0)
  const [misses, setMisses] = useState<typeof deck>([])

  useEffect(() => setBestState(getBest(bestKey)), [bestKey])

  const over = lives <= 0 || (deck.length > 0 && i >= deck.length)
  const f = deck[i]

  const answer = useCallback(
    (saysNormal: boolean) => {
      if (!f || feedback || over) return
      const ok = saysNormal === f.normal
      setFeedback({ ok })
      if (ok) {
        setScore((s) => s + 10 + Math.min(streak, 10) * 2)
        setStreak((s) => s + 1)
        setTimeout(() => { setFeedback(null); setI((v) => v + 1) }, 900)
      } else {
        setStreak(0)
        setLives((l) => l - 1)
        setMisses((m) => [...m, f])
      }
    },
    [f, feedback, over, streak],
  )

  const cont = useCallback(() => {
    setFeedback(null)
    setI((v) => v + 1)
  }, [])

  useEffect(() => {
    if (over) {
      setBest(bestKey, score)
      setBestState(getBest(bestKey))
    }
  }, [over, score, bestKey])

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'ArrowLeft') answer(true)
      else if (e.key === 'ArrowRight') answer(false)
      else if ((e.key === 'Enter' || e.key === ' ') && feedback && !feedback.ok) cont()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [answer, cont, feedback])

  function restart() {
    setSeed((s) => s + 1)
    setI(0); setLives(LIVES); setScore(0); setStreak(0); setFeedback(null); setMisses([])
  }

  if (!deck.length) return <p className="text-center text-slate-400">No findings for these chapters yet.</p>

  if (over && !(feedback && !feedback.ok)) {
    return (
      <div className="mx-auto max-w-lg space-y-4 text-center">
        <div className="rounded-3xl border border-sky-500/30 bg-sky-500/10 p-8">
          <p className="text-sm uppercase tracking-widest text-slate-300">{lives > 0 ? 'You cleared the deck! 🏆' : 'Game over'}</p>
          <p className="mt-3 text-6xl font-black text-white">{score}</p>
          <p className="mt-1 text-sm text-slate-400">Best: {Math.max(best, score)}</p>
        </div>
        {misses.length > 0 && (
          <div className="rounded-2xl border border-white/10 bg-white/5 p-4 text-left">
            <p className="mb-2 text-xs font-semibold uppercase tracking-widest text-slate-400">Review your misses</p>
            <ul className="space-y-2 text-sm">
              {misses.map((m, k) => (
                <li key={k}>
                  <span className="font-semibold text-white">{m.text}</span>{' '}
                  <span className={m.normal ? 'text-emerald-300' : 'text-amber-300'}>→ {m.normal ? 'Expected' : 'Abnormal'}</span>
                  <p className="text-xs text-slate-400">{m.why}</p>
                </li>
              ))}
            </ul>
          </div>
        )}
        <button onClick={restart} className="w-full rounded-xl bg-sky-600 py-3 font-bold text-white hover:bg-sky-500">Play again →</button>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-lg">
      <div className="mb-4 flex items-center justify-between text-sm">
        <span className="text-lg">{'❤️'.repeat(Math.max(lives, 0))}{'🖤'.repeat(LIVES - Math.max(lives, 0))}</span>
        <span className="font-bold text-white">{score} pts {streak >= 3 && <span className="ml-1 text-orange-300">🔥{streak}</span>}</span>
        <span className="text-xs text-slate-500">Best {best}</span>
      </div>

      <div
        className={`flex min-h-[190px] flex-col items-center justify-center rounded-3xl border p-6 text-center transition ${
          feedback ? (feedback.ok ? 'border-emerald-500 bg-emerald-500/10' : 'border-red-500 bg-red-500/10') : 'border-sky-500/30 bg-slate-800/70'
        }`}
      >
        <span className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-sky-300">Ch {f.chapter} · Assessment finding</span>
        <p className="text-xl font-bold leading-snug text-white">{f.text}</p>
        {feedback && (
          <div className="mt-4 text-sm">
            <p className={`font-bold ${feedback.ok ? 'text-emerald-300' : 'text-red-300'}`}>
              {feedback.ok ? '✓ ' : '✗ '}
              {f.normal ? 'Expected / normal' : 'Abnormal — needs follow-up'}
            </p>
            <p className="mt-1 text-slate-300">{f.why}</p>
          </div>
        )}
      </div>

      {feedback && !feedback.ok ? (
        <button onClick={cont} className="mt-4 w-full rounded-xl bg-white/10 py-4 font-bold text-white hover:bg-white/15">Got it — continue →</button>
      ) : (
        <div className="mt-4 grid grid-cols-2 gap-3">
          <button onClick={() => answer(true)} className="rounded-2xl border border-emerald-500/40 bg-emerald-500/15 py-5 text-lg font-black text-emerald-200 transition hover:bg-emerald-500/25 active:scale-95">
            ✓ Expected
          </button>
          <button onClick={() => answer(false)} className="rounded-2xl border border-amber-500/40 bg-amber-500/15 py-5 text-lg font-black text-amber-200 transition hover:bg-amber-500/25 active:scale-95">
            ⚠ Abnormal
          </button>
        </div>
      )}
      <p className="mt-3 text-center text-[11px] text-slate-500">Tip: on a keyboard use ← for Expected, → for Abnormal</p>
    </div>
  )
}
