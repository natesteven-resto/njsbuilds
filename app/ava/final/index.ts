import type { CaseStudy, CramSection, Finding, Question } from './types'
import { PACK_A } from './pack-a'
import { PACK_B } from './pack-b'
import { PACK_C } from './pack-c'
import { PACK_D } from './pack-d'

const PACKS = [PACK_A, PACK_B, PACK_C, PACK_D]

export const FINAL_QUESTIONS: Question[] = PACKS.flatMap((p) => p.questions)
export const FINAL_CASES: CaseStudy[] = PACKS.flatMap((p) => p.cases)
export const FINAL_FINDINGS: Finding[] = PACKS.flatMap((p) => p.findings)
export const FINAL_CRAM: CramSection[] = PACKS.flatMap((p) => p.cram).sort((a, b) => a.chapter - b.chapter)

/** Health Assessment final exam: Monday, Dec 7, 2026 (local time, 8 AM). */
export const FINAL_EXAM_DATE = new Date(2026, 11, 7, 8, 0, 0)

/** Chapters Ava re-sent on Dec 5 (7:53 PM) — treated as the final exam's focus. */
export const FINAL_FOCUS = [5, 6, 7, 10, 12, 16, 17, 18, 22]
