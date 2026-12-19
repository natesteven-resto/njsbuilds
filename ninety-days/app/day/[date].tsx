import { Stack, useLocalSearchParams } from 'expo-router'
import { ScrollView, Text, View } from 'react-native'
import { pretty } from '../../lib/dates'
import { dayCount, dayNumber, dayStatus } from '../../lib/model'
import { useLogs, useRun, useToday } from '../../lib/store'
import { DayEditor } from '../../ui/DayEditor'
import { Big } from '../../ui/kit'
import { statusColors, statusLabel } from '../../ui/status'
import { useC } from '../../ui/theme'

/** One day of the run: what got done and that day's journal. Past days can still be filled in. */
export default function Day() {
  const c = useC()
  const { date } = useLocalSearchParams<{ date: string }>()
  const run = useRun()
  const today = useToday()
  const logs = useLogs(run?.id)
  if (!run || !date) return null
  const log = logs[date]
  const st = dayStatus(run, log, date, today)
  const { done, total } = dayCount(run, log)
  const col = statusColors(c, st)
  return (
    <ScrollView style={{ backgroundColor: c.bg }} contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
      automaticallyAdjustKeyboardInsets keyboardDismissMode="interactive" keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: `Day ${dayNumber(run, date)}` }} />
      <View style={{ paddingHorizontal: 4, marginBottom: 16, gap: 8 }}>
        <Big size={30}>{pretty(date, { weekday: 'long', month: 'long', day: 'numeric' })}</Big>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <View style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10, backgroundColor: col.bg, borderWidth: st === 'open' ? 1.5 : 0, borderColor: c.accent }}>
            <Text style={{ fontSize: 13, fontWeight: '700', color: col.fg }}>{statusLabel(st)}</Text>
          </View>
          <Text style={{ fontSize: 15, color: c.label2 }}>{done} of {total} rules</Text>
        </View>
      </View>
      {st === 'future'
        ? <Text style={{ fontSize: 17, color: c.label2 }}>This day hasn’t happened yet.</Text>
        : <DayEditor run={run} date={date} log={log} />}
    </ScrollView>
  )
}
