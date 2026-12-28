/**
 * Money — the one place pages get their data from. Server only.
 *
 * getSnapshot() checks access first, so no page can show real data by
 * forgetting to. Both functions are memoized per request.
 */

import 'server-only'

import { cache } from 'react'

import { type Analysis, analyze } from './analyze'
import { requireAccess } from './auth'
import { moneyTz } from './config'
import { loadLiveSnapshot } from './db'
import { demoSnapshot } from './demo'
import type { Snapshot } from './types'
import { todayIn } from './util'

export const getSnapshot = cache(async (): Promise<Snapshot> => {
  const mode = await requireAccess()
  const asOf = todayIn(moneyTz())
  return mode === 'live' ? loadLiveSnapshot(asOf) : demoSnapshot(asOf)
})

export const getAnalysis = cache(async (): Promise<Analysis> => analyze(await getSnapshot()))
