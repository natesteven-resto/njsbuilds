import * as Notifications from 'expo-notifications'
import { addDays, ymd } from './dates'
import { DEFAULT_REMINDERS, dayCount, dayNumber, ruleDone, type DB } from './model'
import { activeRun } from './store'

/** How many days ahead to schedule. iOS keeps at most 64 pending; this uses up to 2 a day. */
const AHEAD = 14

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
})

/** Ask only when the user turns reminders on. Returns whether they're allowed. */
export async function askPermission() {
  const now = await Notifications.getPermissionsAsync()
  if (now.granted) return true
  if (!now.canAskAgain) return false
  return (await Notifications.requestPermissionsAsync({ ios: { allowAlert: true, allowSound: true, allowBadge: false } })).granted
}

export function timeLabel(minutes: number) {
  const d = new Date(2000, 0, 1, Math.floor(minutes / 60), minutes % 60)
  return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
}

function at(date: string, minutes: number) {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(y, m - 1, d, Math.floor(minutes / 60), minutes % 60)
}

function list(names: string[]) {
  if (names.length <= 2) return names.join(' and ')
  return `${names.slice(0, 2).join(', ')} and ${names.length - 2} more`
}

let running: Promise<void> = Promise.resolve()

/**
 * Replace every scheduled reminder with fresh ones for the next two weeks.
 * Morning: "Day 23 of 90". Evening: what's still left today (skipped once the day is complete).
 * Called whenever the data changes, so the evening text stays current.
 */
export function syncReminders(db: DB) {
  running = running.then(() => doSync(db)).catch((e) => console.warn('Reminders', e))
  return running
}

async function doSync(db: DB) {
  await Notifications.cancelAllScheduledNotificationsAsync()
  const r = db.reminders ?? DEFAULT_REMINDERS
  const run = activeRun(db)
  if (!r.on || !run) return
  if (!(await Notifications.getPermissionsAsync()).granted) return
  const now = new Date()
  const today = ymd()
  const logs = db.logs[run.id] ?? {}
  for (let i = 0; i < AHEAD; i++) {
    const date = addDays(today, i)
    const day = dayNumber(run, date)
    if (day < 1 || day > run.days) continue
    const morning = at(date, r.morning)
    if (morning > now) {
      await schedule(morning, `Day ${day} of ${run.days}`, `${run.rules.length} rules today. ${run.goals[0] ? `Goal: ${run.goals[0]}` : 'You’ve got this.'}`)
    }
    const evening = at(date, r.evening)
    if (evening <= now) continue
    const log = logs[date]
    const left = run.rules.filter((rule) => !ruleDone(rule, log))
    if (left.length === 0) continue
    const { done } = dayCount(run, log)
    const body = i === 0 && done > 0
      ? `${left.length} left: ${list(left.map((x) => x.title))}.`
      : `Check off today’s rules and write your journal before bed.`
    await schedule(evening, i === 0 && done > 0 ? `Day ${day}: almost there` : `Day ${day}: how did it go?`, body)
  }
  if (__DEV__) {
    const all = await Notifications.getAllScheduledNotificationsAsync()
    console.log(`[reminders] ${all.length} scheduled`, all.slice(0, 3).map((n) => `${n.content.title} | ${n.content.body}`))
  }
}

function schedule(date: Date, title: string, body: string) {
  return Notifications.scheduleNotificationAsync({
    content: { title, body },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date },
  })
}
