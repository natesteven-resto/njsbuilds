'use client'

import { createContext, useContext } from 'react'
import type { Issue, Reminder, Tenant, Transaction } from '../_lib/types'

export type TxPrefill = Partial<Omit<Transaction, 'id' | 'createdAt' | 'updatedAt'>> & { /** Link the saved transaction to this issue. */ issueId?: string }
export type TenantPrefill = Partial<Omit<Tenant, 'id' | 'createdAt'>>
export type IssuePrefill = Partial<Omit<Issue, 'id' | 'createdAt' | 'updatedAt'>>
export type ReminderPrefill = Partial<Omit<Reminder, 'id' | 'createdAt'>>

export interface UIApi {
  /** Open the transaction sheet. Pass an existing transaction to edit, or a prefill for a new one. */
  openTx: (opts?: { edit?: Transaction; prefill?: TxPrefill }) => void
  openTenant: (opts?: { edit?: Tenant; prefill?: TenantPrefill }) => void
  openIssue: (opts?: { edit?: Issue; prefill?: IssuePrefill }) => void
  openReminder: (opts?: { edit?: Reminder; prefill?: ReminderPrefill }) => void
  toast: (message: string, action?: { label: string; onClick: () => void }) => void
}

const noop = () => {}
export const UIContext = createContext<UIApi>({ openTx: noop, openTenant: noop, openIssue: noop, openReminder: noop, toast: noop })

export function useUI(): UIApi {
  return useContext(UIContext)
}
