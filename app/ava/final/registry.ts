// Data behind the "final exam" study modes (case studies, Normal or Not?, cram sheets), per subject.
import type { CaseStudy, CramSection, Finding } from './types'
import { FINAL_CASES, FINAL_CRAM, FINAL_FINDINGS, FINAL_FOCUS } from '.'
import { PF_CASES, PF_CRAM, PF_FINDINGS } from '../patho-final'

export type FinalSet = { cases: CaseStudy[]; findings: Finding[]; cram: CramSection[]; focus?: number[] }

export const FINAL_SETS = {
  'ha-final': { cases: FINAL_CASES, findings: FINAL_FINDINGS, cram: FINAL_CRAM, focus: FINAL_FOCUS },
  'patho-final': { cases: PF_CASES, findings: PF_FINDINGS, cram: PF_CRAM },
} satisfies Record<string, FinalSet>

export type FinalSubject = keyof typeof FINAL_SETS
export function isFinalSubject(s: string): s is FinalSubject {
  return s in FINAL_SETS
}
