'use client'

import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import Tutor from './Tutor'
import MockTest from './MockTest'
import Flashcards from './games/Flashcards'
import Matching from './games/Matching'
import TimedQuiz from './games/TimedQuiz'
import CaseScenarios from './games/CaseScenarios'
import NCLEXPractice from './games/NCLEXPractice'
import { SUBJECTS, ALL_QUESTIONS, type SubjectId } from './lib'
import CaseStudies from './final/CaseStudies'
import NormalOrNot from './final/NormalOrNot'
import CramSheets from './final/CramSheets'
import { FINAL_EXAM_DATE, FINAL_FOCUS } from './final'
import { isFinalSubject, type FinalSubject } from './final/registry'
import { getStatsServerSnapshot, getStatsSnapshot, onProgressChange, resetProgress } from './progress'

type View = 'home' | 'subject' | 'games' | 'nclex' | 'test' | 'cases' | 'normal' | 'cram' | 'weak'
type Game = 'flashcards' | 'matching' | 'timed' | 'cases' | null

// Color maps per subject
const COLOR_MAP = {
  'patho-final': {
    border: 'border-indigo-500/40',
    borderHover: 'hover:border-indigo-400',
    bg: 'bg-indigo-600/20',
    bgGrad: 'from-indigo-600/20',
    text: 'text-indigo-300',
    textHover: 'hover:text-indigo-200',
    pill: 'border-indigo-400 bg-indigo-500/20',
    shadow: 'hover:shadow-indigo-500/10',
    glow: 'bg-[radial-gradient(ellipse_at_top,rgba(99,102,241,0.18),transparent_55%)]',
    tabActive: 'border-indigo-400 bg-indigo-500/20 text-white',
    btn: 'bg-indigo-600 hover:bg-indigo-500',
    btnGrad: 'from-indigo-500 to-violet-600',
    progress: 'bg-indigo-400',
  },
  'ha-final': {
    border: 'border-sky-500/40',
    borderHover: 'hover:border-sky-400',
    bg: 'bg-sky-600/20',
    bgGrad: 'from-sky-600/20',
    text: 'text-sky-300',
    textHover: 'hover:text-sky-200',
    pill: 'border-sky-400 bg-sky-500/20',
    shadow: 'hover:shadow-sky-500/10',
    glow: 'bg-[radial-gradient(ellipse_at_top,rgba(14,165,233,0.15),transparent_55%)]',
    tabActive: 'border-sky-400 bg-sky-500/20 text-white',
    btn: 'bg-sky-600 hover:bg-sky-500',
    btnGrad: 'from-sky-500 to-indigo-600',
    progress: 'bg-sky-400',
  },
  patho: {
    border: 'border-violet-500/40',
    borderHover: 'hover:border-violet-400',
    bg: 'bg-violet-600/20',
    bgGrad: 'from-violet-600/20',
    text: 'text-violet-300',
    textHover: 'hover:text-violet-200',
    pill: 'border-violet-400 bg-violet-500/20',
    shadow: 'hover:shadow-violet-500/10',
    glow: 'bg-[radial-gradient(ellipse_at_top,rgba(139,92,246,0.15),transparent_55%)]',
    tabActive: 'border-violet-400 bg-violet-500/20 text-white',
    btn: 'bg-violet-600 hover:bg-violet-500',
    btnGrad: 'from-violet-500 to-fuchsia-600',
    progress: 'bg-violet-400',
  },
  'health-assessment': {
    border: 'border-teal-500/40',
    borderHover: 'hover:border-teal-400',
    bg: 'bg-teal-600/20',
    bgGrad: 'from-teal-600/20',
    text: 'text-teal-300',
    textHover: 'hover:text-teal-200',
    pill: 'border-teal-400 bg-teal-500/20',
    shadow: 'hover:shadow-teal-500/10',
    glow: 'bg-[radial-gradient(ellipse_at_top,rgba(20,184,166,0.15),transparent_55%)]',
    tabActive: 'border-teal-400 bg-teal-500/20 text-white',
    btn: 'bg-teal-600 hover:bg-teal-500',
    btnGrad: 'from-teal-500 to-cyan-600',
    progress: 'bg-teal-400',
  },
  foundations: {
    border: 'border-amber-500/40',
    borderHover: 'hover:border-amber-400',
    bg: 'bg-amber-600/20',
    bgGrad: 'from-amber-600/20',
    text: 'text-amber-300',
    textHover: 'hover:text-amber-200',
    pill: 'border-amber-400 bg-amber-500/20',
    shadow: 'hover:shadow-amber-500/10',
    glow: 'bg-[radial-gradient(ellipse_at_top,rgba(245,158,11,0.15),transparent_55%)]',
    tabActive: 'border-amber-400 bg-amber-500/20 text-white',
    btn: 'bg-amber-600 hover:bg-amber-500',
    btnGrad: 'from-amber-500 to-orange-600',
    progress: 'bg-amber-400',
  },
  math: {
    border: 'border-rose-500/40',
    borderHover: 'hover:border-rose-400',
    bg: 'bg-rose-600/20',
    bgGrad: 'from-rose-600/20',
    text: 'text-rose-300',
    textHover: 'hover:text-rose-200',
    pill: 'border-rose-400 bg-rose-500/20',
    shadow: 'hover:shadow-rose-500/10',
    glow: 'bg-[radial-gradient(ellipse_at_top,rgba(244,63,94,0.15),transparent_55%)]',
    tabActive: 'border-rose-400 bg-rose-500/20 text-white',
    btn: 'bg-rose-600 hover:bg-rose-500',
    btnGrad: 'from-rose-500 to-pink-600',
    progress: 'bg-rose-400',
  },
} as const

function subscribeMinute(cb: () => void) {
  const t = setInterval(cb, 30_000)
  return () => clearInterval(t)
}

function Countdown() {
  // Minute-resolution clock; null during server render to avoid hydration mismatch.
  const minute = useSyncExternalStore(subscribeMinute, () => Math.floor(Date.now() / 60_000), () => null)
  if (minute === null) return null
  const now = minute * 60_000
  const ms = FINAL_EXAM_DATE.getTime() - now
  if (ms <= -12 * 3_600_000) return <span>Exam done ✓</span>
  if (ms <= 0) return <span>Exam day — you&apos;ve got this! 💪</span>
  const d = Math.floor(ms / 86_400_000)
  const h = Math.floor((ms % 86_400_000) / 3_600_000)
  return (
    <span>
      {d > 0 && <><b className="text-white">{d}</b> day{d === 1 ? '' : 's'} </>}
      <b className="text-white">{h}</b> hr{h === 1 ? '' : 's'} until the final
    </span>
  )
}

function useStats() {
  return useSyncExternalStore(onProgressChange, getStatsSnapshot, getStatsServerSnapshot)
}

function ModeCard({ icon, title, desc, cta, onClick, colors, badge }: {
  icon: string; title: string; desc: string; cta: string; onClick: () => void
  colors: { border: string; bgGrad: string; borderHover: string; shadow: string; text: string }
  badge?: string
}) {
  return (
    <button
      onClick={onClick}
      className={`group relative rounded-3xl border ${colors.border} bg-gradient-to-br ${colors.bgGrad} to-slate-900 p-5 text-left transition ${colors.borderHover} hover:shadow-xl ${colors.shadow}`}
    >
      {badge && (
        <span className="absolute right-4 top-4 rounded-full bg-emerald-500 px-2 py-0.5 text-[10px] font-bold text-white">{badge}</span>
      )}
      <div className="mb-2 text-3xl">{icon}</div>
      <h3 className="font-bold text-white">{title}</h3>
      <p className="mt-1.5 text-xs text-slate-400">{desc}</p>
      <span className={`mt-3 inline-block text-xs font-semibold ${colors.text} transition group-hover:translate-x-0.5`}>{cta} →</span>
    </button>
  )
}

export default function AvaPage() {
  const [view, setView] = useState<View>('home')
  const [subject, setSubject] = useState<SubjectId>('patho-final')
  const [game, setGame] = useState<Game>(null)
  const [selectedChapters, setSelectedChapters] = useState<number[]>([])  // empty = all
  const stats = useStats()

  const subjectData = SUBJECTS[subject]
  const colors = COLOR_MAP[subject]
  const chapterList = Object.keys(subjectData.chapters).map(Number)
  const chapterNames = subjectData.chapters as Record<number, string>
  const isFinal = isFinalSubject(subject)
  const isHAFinal = subject === 'ha-final'
  const finalSubject = subject as FinalSubject

  // Active chapters: empty means all
  const activeChapters = useMemo(
    () => (selectedChapters.length === 0 ? chapterList : selectedChapters),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selectedChapters, subject],
  )

  // Weak spots: questions in this subject whose latest attempt was wrong
  const weakIds = useMemo(
    () => ALL_QUESTIONS.filter((q) => q.subject === subject && q.type !== 'tf' && stats[q.id] && !stats[q.id].last).map((q) => q.id),
    [stats, subject],
  )
  const totalWeak = useMemo(
    () => ALL_QUESTIONS.filter((q) => q.type !== 'tf' && stats[q.id] && !stats[q.id].last).length,
    [stats],
  )
  const [weakSnapshot, setWeakSnapshot] = useState<string[]>([])

  function chapterMastery(c: number) {
    const qs = ALL_QUESTIONS.filter((q) => q.subject === subject && q.chapter === c)
    const seen = qs.filter((q) => stats[q.id])
    const right = seen.filter((q) => stats[q.id].last).length
    return { total: qs.length, seen: seen.length, pct: qs.length ? Math.round((right / qs.length) * 100) : 0 }
  }

  function pickSubject(id: SubjectId) {
    setSubject(id)
    setSelectedChapters(id === 'ha-final' ? [...FINAL_FOCUS] : [])
    setGame(null)
    setView('subject')
  }

  function toggleChapter(c: number) {
    setSelectedChapters((prev) =>
      prev.includes(c) ? prev.filter((x) => x !== c) : [...prev, c].sort((a, b) => a - b)
    )
  }

  function goHome() {
    setView('home')
    setGame(null)
    setSelectedChapters([])
  }

  function goSubject() {
    setView('subject')
    setGame(null)
  }

  function startWeak() {
    setWeakSnapshot(weakIds)
    setView('weak')
  }

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }, [view])

  const contextHint =
    view === 'test' ? `taking a mock test on ${subjectData.name}`
    : view === 'nclex' ? `doing NCLEX practice for ${subjectData.name}`
    : view === 'cases' ? `working Next-Gen NCLEX case studies for ${subjectData.name}`
    : view === 'normal' ? `playing "Normal or Not?" (expected vs abnormal assessment findings)`
    : view === 'cram' ? `reading cram sheets for ${subjectData.name}`
    : view === 'weak' ? `reviewing questions she missed in ${subjectData.name}`
    : game ? `playing ${game} for ${subjectData.name}`
    : undefined

  const subjectQCount = ALL_QUESTIONS.filter(q => q.subject === subject).length
  const finalQCount = ALL_QUESTIONS.filter(q => q.subject === 'ha-final').length
  const pfQCount = ALL_QUESTIONS.filter(q => q.subject === 'patho-final').length

  const backBar = (label: string) => (
    <div className="mb-5 flex items-center gap-3">
      <button onClick={goSubject} className="rounded-xl border border-white/10 px-3 py-2 text-xs font-semibold text-slate-400 transition hover:bg-white/5">
        ← {subjectData.name}
      </button>
      <span className="text-sm font-semibold text-white">{label}</span>
    </div>
  )

  const chapterPicker = (
    <div className="mb-5 rounded-2xl border border-white/10 bg-white/5 p-4">
      <p className="mb-2 text-xs font-semibold uppercase tracking-widest text-slate-500">Focus chapters</p>
      <div className="flex flex-wrap gap-2">
        <button
          onClick={() => setSelectedChapters([])}
          className={`rounded-full border px-3 py-1.5 text-xs font-medium transition ${
            selectedChapters.length === 0 ? colors.tabActive : 'border-white/10 text-slate-400'
          }`}
        >
          All
        </button>
        {isHAFinal && (
          <button
            onClick={() => setSelectedChapters([...FINAL_FOCUS])}
            className={`rounded-full border px-3 py-1.5 text-xs font-medium transition ${
              selectedChapters.join() === FINAL_FOCUS.join() ? 'border-yellow-400 bg-yellow-400/20 text-yellow-100' : 'border-yellow-400/30 text-yellow-300/80'
            }`}
          >
            ⭐ Final focus
          </button>
        )}
        {chapterList.map((c) => (
          <button
            key={c}
            onClick={() => toggleChapter(c)}
            title={chapterNames[c]}
            className={`rounded-full border px-3 py-1.5 text-xs font-medium transition ${
              selectedChapters.includes(c) ? colors.tabActive : 'border-white/10 text-slate-400'
            }`}
          >
            Ch {c}
          </button>
        ))}
      </div>
    </div>
  )

  return (
    <main className="min-h-screen bg-slate-950 text-white">
      <div className={`pointer-events-none fixed inset-0 ${colors.glow} print:hidden`} />
      <div className="relative mx-auto max-w-4xl px-5 py-10">

        {/* Header */}
        <header className="mb-8 text-center print:hidden">
          {view !== 'home' && (
            <button
              onClick={goHome}
              className="mb-4 flex items-center gap-1.5 rounded-xl border border-white/10 px-3 py-2 text-xs font-semibold text-slate-400 transition hover:bg-white/5"
            >
              ← Home
            </button>
          )}
          <button onClick={goHome} className="inline-block">
            <h1 className="bg-gradient-to-r from-violet-400 via-fuchsia-400 to-pink-400 bg-clip-text text-3xl font-black tracking-tight text-transparent sm:text-4xl">
              Ava&apos;s Study Tool
            </h1>
          </button>
          <p className="mt-2 text-sm text-slate-400">NCLEX-Ready Nursing Review · Fort Hays State</p>
        </header>

        {/* ─────── HOME ─────── */}
        {view === 'home' && (
          <div className="space-y-6">
            {/* Final exam hero: Patho final (next up) */}
            <button
              onClick={() => pickSubject('patho-final')}
              className="group relative w-full overflow-hidden rounded-3xl border border-indigo-400/50 bg-gradient-to-br from-indigo-600/30 via-violet-700/20 to-slate-900 p-6 text-left transition hover:border-indigo-300 hover:shadow-2xl hover:shadow-indigo-500/20"
            >
              <div className="absolute -right-6 -top-6 text-[110px] opacity-10">🧠</div>
              <span className="inline-block rounded-full bg-yellow-400 px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-slate-900">
                Up next · Patho Final
              </span>
              <h2 className="mt-3 text-2xl font-black text-white sm:text-3xl">Pathophysiology Final</h2>
              <p className="mt-1 text-sm text-indigo-200">The big one — you&apos;ve got this. 💜</p>
              <p className="mt-3 max-w-xl text-sm text-slate-300">
                {pfQCount} NCLEX questions · unfolding case studies · Normal-or-Not game · cram sheets — built from your Ch 6–20 + Life Span slides, plus fluids, electrolytes &amp; acid-base.
              </p>
              <p className="mt-4 text-sm font-bold text-indigo-300 transition group-hover:translate-x-1">Start studying →</p>
            </button>

            <button
              onClick={() => pickSubject('ha-final')}
              className="group flex w-full items-center gap-4 rounded-2xl border border-sky-400/30 bg-gradient-to-br from-sky-600/15 to-slate-900 p-4 text-left transition hover:border-sky-300"
            >
              <span className="text-3xl">🎓</span>
              <span className="flex-1">
                <span className="block font-bold text-white">Health Assessment Final</span>
                <span className="block text-xs text-sky-200"><Countdown /> · {finalQCount} questions</span>
              </span>
              <span className="text-xs font-semibold text-sky-300 transition group-hover:translate-x-0.5">Review →</span>
            </button>

            {totalWeak > 0 && (
              <div className="flex items-center gap-3 rounded-2xl border border-orange-400/30 bg-orange-500/10 p-4">
                <span className="text-2xl">🎯</span>
                <p className="flex-1 text-sm text-orange-100">
                  You have <b>{totalWeak}</b> missed question{totalWeak === 1 ? '' : 's'} saved. Open a subject and tap <b>Weak Spots</b> to retry them.
                </p>
              </div>
            )}

            <p className="pt-2 text-xs font-semibold uppercase tracking-widest text-slate-500">Earlier units</p>
            <div className="grid grid-cols-2 gap-4">
              {(Object.keys(SUBJECTS) as SubjectId[]).filter((sid) => !isFinalSubject(sid)).map((sid) => {
                const s = SUBJECTS[sid]
                const c = COLOR_MAP[sid]
                const qCount = ALL_QUESTIONS.filter(q => q.subject === sid).length
                return (
                  <button
                    key={sid}
                    onClick={() => pickSubject(sid)}
                    className={`group rounded-3xl border ${c.border} bg-gradient-to-br ${c.bgGrad} to-slate-900 p-5 text-left transition ${c.borderHover} hover:shadow-xl ${c.shadow}`}
                  >
                    <div className="mb-2 text-3xl">{s.icon}</div>
                    <h2 className="text-base font-bold leading-tight text-white">{s.name}</h2>
                    <p className={`mt-1 text-xs ${c.text}`}>{qCount} questions</p>
                    <p className={`mt-3 text-xs font-semibold ${c.text} transition group-hover:translate-x-0.5`}>
                      Study now →
                    </p>
                  </button>
                )
              })}
            </div>

            <div className="rounded-2xl border border-white/10 bg-white/5 p-4 text-center">
              <p className="text-sm text-slate-300">💬 AI Tutor always available — tap the chat button anytime</p>
            </div>
          </div>
        )}

        {/* ─────── SUBJECT ─────── */}
        {view === 'subject' && (
          <div className="space-y-6">
            <div className="flex items-center gap-3">
              <button onClick={goHome} className="rounded-xl border border-white/10 px-3 py-2 text-xs font-semibold text-slate-400 transition hover:bg-white/5">
                ← Subjects
              </button>
              <div className="flex items-center gap-2">
                <span className="text-2xl">{subjectData.icon}</span>
                <h2 className={`text-xl font-bold ${colors.text}`}>{subjectData.name}</h2>
              </div>
              <span className="ml-auto text-xs text-slate-500">{subjectQCount} questions</span>
            </div>

            {subject === 'patho-final' && (
              <p className="rounded-2xl border border-indigo-400/20 bg-indigo-400/5 p-3 text-xs text-indigo-100/90">
                🧠 Built from your Patho final slides: <b>Ch 6, 7, 10–20 and Life Span: Older Adults</b>, plus <b>Ch 8 Fluids &amp; Electrolytes</b> and <b>Ch 9 Acid-Base</b>. Tap a chapter to focus, or study them all.
              </p>
            )}

            {isHAFinal && (
              <p className="rounded-2xl border border-yellow-400/20 bg-yellow-400/5 p-3 text-xs text-yellow-100/90">
                ⭐ <b>Final focus</b> = the 9 chapters you re-sent (5, 6, 7, 10, 12, 16, 17, 18–21, Peds). It&apos;s selected by default; tap <b>All</b> to include every chapter.
              </p>
            )}

            {chapterPicker}

            {/* Chapter mastery */}
            <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
              <p className="mb-3 text-xs font-semibold uppercase tracking-widest text-slate-500">Chapter mastery</p>
              <div className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
                {activeChapters.map((c) => {
                  const m = chapterMastery(c)
                  return (
                    <div key={c}>
                      <div className="flex justify-between text-xs">
                        <span className="truncate text-slate-300">
                          <span className={`font-semibold ${colors.text}`}>Ch {c}</span> {chapterNames[c]}
                        </span>
                        <span className="ml-2 flex-shrink-0 text-slate-500">{m.pct}%</span>
                      </div>
                      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/10">
                        <div className={`h-full rounded-full ${m.pct >= 80 ? 'bg-emerald-400' : colors.progress}`} style={{ width: `${m.pct}%` }} />
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>

            {/* Mode cards */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              {isFinal && (
                <ModeCard icon="🧩" title="NGN Case Studies" desc="Unfolding patient cases: read the chart, highlight cues, matrix & priority steps" cta="Start a case" onClick={() => setView('cases')} colors={colors} badge="NEW" />
              )}
              <ModeCard icon="🏥" title="NCLEX Practice" desc="SATA, prioritization & close-distractor questions with instant rationales" cta="Practice" onClick={() => setView('nclex')} colors={colors} />
              {isFinal && (
                <ModeCard icon="✅" title="Normal or Not?" desc="Rapid-fire: is this finding expected or abnormal? 3 lives, beat your best" cta="Play" onClick={() => setView('normal')} colors={colors} badge="NEW" />
              )}
              {isFinal && (
                <ModeCard icon="📋" title="Cram Sheets" desc="High-yield facts + mnemonics per chapter. Printable." cta="Review" onClick={() => setView('cram')} colors={colors} badge="NEW" />
              )}
              <ModeCard icon="🎮" title="Study Games" desc="Flashcards, matching, beat-the-clock & quick scenarios" cta="Play" onClick={() => setView('games')} colors={colors} />
              <ModeCard
                icon="📝"
                title="Mock Exam"
                desc="Timed exam with explanations on every miss"
                cta="Start"
                onClick={() => setView('test')}
                colors={{ border: 'border-fuchsia-500/30', bgGrad: 'from-fuchsia-600/20', borderHover: 'hover:border-fuchsia-400', shadow: 'hover:shadow-fuchsia-500/10', text: 'text-fuchsia-300' }}
              />
              <ModeCard
                icon="🎯"
                title={`Weak Spots (${weakIds.length})`}
                desc={weakIds.length ? 'Retry only the questions you got wrong last time' : 'Questions you miss anywhere show up here to retry'}
                cta={weakIds.length ? 'Retry misses' : 'Nothing yet'}
                onClick={() => weakIds.length && startWeak()}
                colors={{ border: 'border-orange-500/30', bgGrad: 'from-orange-600/20', borderHover: 'hover:border-orange-400', shadow: 'hover:shadow-orange-500/10', text: 'text-orange-300' }}
              />
            </div>

            <div className="text-center">
              <button
                onClick={() => { if (confirm('Reset all saved progress and mastery? This cannot be undone.')) resetProgress() }}
                className="text-[11px] text-slate-600 underline-offset-2 hover:text-slate-400 hover:underline"
              >
                Reset my progress
              </button>
            </div>
          </div>
        )}

        {/* ─────── GAMES ─────── */}
        {view === 'games' && (
          <div>
            {backBar('Study Games')}
            {chapterPicker}

            <div className="mb-8 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {([
                ['flashcards', '🃏', 'Flashcards'],
                ['matching', '🔗', 'Matching'],
                ['timed', '⏱️', 'Beat the Clock'],
                ['cases', '🩺', 'Case Scenarios'],
              ] as const).map(([key, icon, label]) => (
                <button
                  key={key}
                  onClick={() => setGame(key)}
                  className={`rounded-2xl border p-4 text-center transition ${
                    game === key ? `${colors.pill} border-opacity-100` : 'border-white/10 bg-white/5 hover:border-white/20'
                  }`}
                >
                  <div className="text-2xl">{icon}</div>
                  <div className="mt-1.5 text-xs font-semibold text-slate-200">{label}</div>
                </button>
              ))}
            </div>

            <div className="min-h-[300px]">
              {!game && <p className="text-center text-slate-500">Pick a game above to start.</p>}
              {game === 'flashcards' && <Flashcards chapters={activeChapters} subject={subject} />}
              {game === 'matching' && <Matching chapters={activeChapters} subject={subject} />}
              {game === 'timed' && <TimedQuiz chapters={activeChapters} subject={subject} />}
              {game === 'cases' && <CaseScenarios chapters={activeChapters} subject={subject} />}
            </div>
          </div>
        )}

        {/* ─────── NCLEX ─────── */}
        {view === 'nclex' && (
          <div>
            {backBar('NCLEX Practice')}
            {chapterPicker}
            <NCLEXPractice key={activeChapters.join()} subject={subject} chapters={activeChapters} />
          </div>
        )}

        {/* ─────── NGN CASE STUDIES ─────── */}
        {view === 'cases' && (
          <div>
            {backBar('NGN Case Studies')}
            {chapterPicker}
            <CaseStudies subject={finalSubject} chapters={activeChapters} chapterNames={chapterNames} />
          </div>
        )}

        {/* ─────── NORMAL OR NOT ─────── */}
        {view === 'normal' && (
          <div>
            {backBar('Normal or Not?')}
            {chapterPicker}
            <NormalOrNot key={subject + activeChapters.join()} subject={finalSubject} chapters={activeChapters} />
          </div>
        )}

        {/* ─────── CRAM ─────── */}
        {view === 'cram' && (
          <div>
            <div className="print:hidden">
              {backBar('Cram Sheets')}
              {chapterPicker}
            </div>
            <CramSheets subject={finalSubject} chapters={activeChapters} chapterNames={chapterNames} />
          </div>
        )}

        {/* ─────── WEAK SPOTS ─────── */}
        {view === 'weak' && (
          <div>
            {backBar('🎯 Weak Spots')}
            <NCLEXPractice subject={subject} chapters={chapterList} ids={weakSnapshot} />
          </div>
        )}

        {/* ─────── TEST ─────── */}
        {view === 'test' && (
          <MockTest
            onExit={goSubject}
            subject={subject}
            chapters={activeChapters}
          />
        )}
      </div>

      <div className="print:hidden">
        <Tutor contextHint={contextHint} />
      </div>
    </main>
  )
}
