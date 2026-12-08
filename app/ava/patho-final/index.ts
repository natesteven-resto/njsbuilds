import type { CaseStudy, CramSection, Finding, Question } from '../final/types'
import { PF_PACK_A } from './pack-a'
import { PF_PACK_B } from './pack-b'
import { PF_PACK_C } from './pack-c'
import { PF_PACK_D } from './pack-d'

const PACKS = [PF_PACK_A, PF_PACK_B, PF_PACK_C, PF_PACK_D]

export const PF_QUESTIONS: Question[] = PACKS.flatMap((p) => p.questions)
export const PF_CASES: CaseStudy[] = PACKS.flatMap((p) => p.cases)
export const PF_FINDINGS: Finding[] = PACKS.flatMap((p) => p.findings)
export const PF_CRAM: CramSection[] = PACKS.flatMap((p) => p.cram).sort((a, b) => a.chapter - b.chapter)
