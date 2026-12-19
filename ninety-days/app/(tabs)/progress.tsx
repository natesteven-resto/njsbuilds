import { router } from 'expo-router'
import { Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { pretty } from '../../lib/dates'
import { dateOf, dayStatus, lastDate, streaks, type DayStatus } from '../../lib/model'
import { useLogs, useRun, useToday } from '../../lib/store'
import { Big, Card, Section, tap, TopFade } from '../../ui/kit'
import { statusColors, statusLabel as label } from '../../ui/status'
import { F, useC } from '../../ui/theme'

const COLS = 10
const GAP = 6

export default function Progress() {
  const c = useC()
  const insets = useSafeAreaInsets()
  const { width } = useWindowDimensions()
  const run = useRun()
  const today = useToday()
  const logs = useLogs(run?.id)
  if (!run) return null
  const s = streaks(run, logs, today)
  const pct = s.counted ? Math.round((s.complete / s.counted) * 100) : 0
  const cell = Math.floor((width - 32 - 32 - GAP * (COLS - 1)) / COLS)

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <ScrollView style={{ backgroundColor: c.bg }} contentContainerStyle={{ paddingTop: insets.top + 12, paddingHorizontal: 16, paddingBottom: 40 }}>
        <View style={{ paddingHorizontal: 4 }}>
          <Text style={{ fontSize: 15, fontWeight: '600', color: c.label2 }}>{pretty(run.start, { month: 'short', day: 'numeric' })} – {pretty(lastDate(run), { month: 'short', day: 'numeric', year: 'numeric' })}</Text>
          <Big size={40}>{run.name}</Big>
        </View>

        <View style={{ flexDirection: 'row', gap: 10, marginTop: 16 }}>
          <Stat label="Streak" value={s.current} unit={s.current === 1 ? 'day' : 'days'} accent />
          <Stat label="Best" value={s.best} unit={s.best === 1 ? 'day' : 'days'} />
          <Stat label="Complete" value={pct} unit="%" />
        </View>

        <Card style={{ marginTop: 12, padding: 16 }}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: GAP }}>
            {Array.from({ length: run.days }, (_, i) => {
              const day = i + 1
              const date = dateOf(run, day)
              const st = dayStatus(run, logs[date], date, today)
              const col = statusColors(c, st)
              return (
                <Pressable key={day} accessibilityRole="button" accessibilityLabel={`Day ${day}, ${pretty(date)}, ${label(st)}`} disabled={st === 'future'}
                  onPress={() => { tap(); router.push(`/day/${date}`) }}
                  style={({ pressed }) => ({ width: cell, height: cell, borderRadius: 7, backgroundColor: col.bg, alignItems: 'center', justifyContent: 'center', borderWidth: st === 'open' ? 2 : 0, borderColor: c.accent, opacity: pressed ? 0.6 : 1 })}>
                  <Text style={{ fontFamily: F.displaySemi, fontSize: cell > 30 ? 12 : 10, color: col.fg }}>{day}</Text>
                </Pressable>
              )
            })}
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 14, marginTop: 16 }}>
            {(['complete', 'partial', 'missed', 'open'] as DayStatus[]).map((st) => (
              <View key={st} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <View style={{ width: 12, height: 12, borderRadius: 3, backgroundColor: statusColors(c, st).bg, borderWidth: st === 'open' ? 1.5 : 0, borderColor: c.accent }} />
                <Text style={{ fontSize: 13, color: c.label2 }}>{label(st)}</Text>
              </View>
            ))}
          </View>
        </Card>
        <Text style={{ fontSize: 13, color: c.label3, marginTop: 8, paddingHorizontal: 4 }}>Tap a day to see what you did and read that day’s journal.</Text>

        <Section title="Goals" />
        <Card style={{ gap: 12 }}>
          {run.goals.map((g, i) => (
            <View key={i} style={{ flexDirection: 'row', gap: 12 }}>
              <Text style={{ fontFamily: F.display, fontSize: 17, color: c.accent, width: 16 }}>{i + 1}</Text>
              <Text style={{ flex: 1, fontSize: 17, lineHeight: 23, color: c.label }}>{g}</Text>
            </View>
          ))}
        </Card>
      </ScrollView>
      <TopFade />
    </View>
  )
}

function Stat({ label, value, unit, accent }: { label: string; value: number; unit: string; accent?: boolean }) {
  const c = useC()
  return (
    <Card style={{ flex: 1, paddingVertical: 14, backgroundColor: accent ? c.accent : c.card }}>
      <Text style={{ fontSize: 13, fontWeight: '600', color: accent ? '#FFFFFFCC' : c.label2 }}>{label}</Text>
      <Text style={{ fontFamily: F.display, fontSize: 32, color: accent ? '#fff' : c.label, marginTop: 2 }}>
        {value}<Text style={{ fontFamily: F.displayMed, fontSize: 15, color: accent ? '#FFFFFFCC' : c.label2 }}> {unit}</Text>
      </Text>
    </Card>
  )
}
