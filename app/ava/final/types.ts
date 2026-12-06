// Shared types for the Health Assessment FINAL section (Wilson et al. slide decks).
import type { Question } from '../questions'

export type { Question }

/** One step of an unfolding NCLEX (Next-Gen) case study. */
export type CaseStep =
  | {
      kind: 'mc' | 'priority'
      prompt: string
      options: string[]
      answer: number
      rationale: string
    }
  | {
      kind: 'sata'
      prompt: string
      options: string[]
      answers: number[]
      rationale: string
    }
  | {
      /** "Highlight the findings that require follow-up" — pick from list of findings. */
      kind: 'highlight'
      prompt: string
      findings: string[]
      answers: number[] // indices of findings that ARE concerning / should be highlighted
      rationale: string
    }
  | {
      /** Matrix: each row gets exactly one column (e.g. Expected / Unexpected, or Indicated / Not indicated). */
      kind: 'matrix'
      prompt: string
      columns: string[] // 2-3 columns
      rows: { text: string; answer: number }[] // answer = column index
      rationale: string
    }

export type CaseStudy = {
  id: string
  chapter: number
  title: string
  /** Short patient intro shown at top, e.g. "Mr. Lopez, 68, admitted with..." */
  patient: string
  /** Chart tabs revealed with the case (nurses' notes, vitals, history, labs). */
  chart: { tab: string; content: string }[]
  /** 3-6 steps following the NCLEX clinical judgment model: recognize cues -> analyze -> prioritize -> act -> evaluate. */
  steps: CaseStep[]
}

/** A single assessment finding for the "Normal or Not?" rapid-fire game. */
export type Finding = {
  chapter: number
  text: string
  normal: boolean
  why: string
}

/** High-yield cram facts per chapter. */
export type CramSection = {
  chapter: number
  facts: string[] // 8-15 concise bullet facts; may use **bold** for key terms
  mnemonics?: { name: string; meaning: string }[]
}

export type ChapterPack = {
  questions: Question[]
  cases: CaseStudy[]
  findings: Finding[]
  cram: CramSection[]
}
