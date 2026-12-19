import { router } from 'expo-router'
import { ScrollView, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { pretty } from '../../lib/dates'
import { dayCount, dayNumber, streaks } from '../../lib/model'
import { useLogs, useRun, useToday } from '../../lib/store'
import { DayEditor } from '../../ui/DayEditor'
import { Bar, Big, Btn, Card, Icon, TopFade } from '../../ui/kit'
import { F, useC } from '../../ui/theme'

export default function Today() {
  const c = useC()
  const insets = useSafeAreaInsets()
  const run = useRun()
  const today = useToday()
  const logs = useLogs(run?.id)
  if (!run) return null
  const log = logs[today]
  const day = dayNumber(run, today)
  const { done, total } = dayCount(run, log)
  const { current } = streaks(run, logs, today)
  const complete = total > 0 && done === total

  const top = (
    <Text style={{ fontSize: 15, fontWeight: '600', color: c.label2 }}>{pretty(today, { weekday: 'long', month: 'long', day: 'numeric' })}</Text>
  )
  if (day < 1 || day > run.days) {
    const before = day < 1
    return (
      <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top + 16, paddingHorizontal: 20, gap: 16 }}>
        {top}
        <Big size={40}>{before ? `Day 1 is in ${1 - day} day${day === 0 ? '' : 's'}` : `${run.days} days, done.`}</Big>
        <Text style={{ fontSize: 17, lineHeight: 24, color: c.label2 }}>
          {before ? `${run.name} starts ${pretty(run.start, { weekday: 'long', month: 'long', day: 'numeric' })}. Your goals:` : 'Look back at your grid, then start the next 90 days.'}
        </Text>
        {before && run.goals.map((g, i) => <Text key={i} style={{ fontSize: 17, color: c.label }}>{i + 1}. {g}</Text>)}
        {!before && <Btn title="Start the next 90 days" icon="arrow.clockwise" onPress={() => router.push('/setup')} />}
      </View>
    )
  }

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <ScrollView style={{ backgroundColor: c.bg }} contentContainerStyle={{ paddingTop: insets.top + 12, paddingHorizontal: 16, paddingBottom: 40 }}
        automaticallyAdjustKeyboardInsets keyboardDismissMode="interactive" keyboardShouldPersistTaps="handled">
        <View style={{ paddingHorizontal: 4 }}>
          {top}
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 10, marginTop: 2 }}>
            <Big size={56}>Day {day}</Big>
            <Text style={{ fontFamily: F.displayMed, fontSize: 22, color: c.label3 }}>of {run.days}</Text>
          </View>
        </View>
        <Card style={{ marginTop: 14, marginBottom: 18, gap: 12, backgroundColor: complete ? c.done : c.card }}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Text style={{ flex: 1, fontSize: 17, fontWeight: '600', color: complete ? '#fff' : c.label }}>
              {complete ? 'Every rule done today' : `${done} of ${total} done`}
            </Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 12, backgroundColor: complete ? '#FFFFFF33' : c.accentSoft }}>
              <Icon name="flame.fill" size={15} color={complete ? '#fff' : c.accent} />
              <Text style={{ fontFamily: F.displaySemi, fontSize: 15, color: complete ? '#fff' : c.accent }}>{current}</Text>
            </View>
          </View>
          <Bar value={total ? done / total : 0} color={complete ? '#fff' : c.accent} height={8} />
        </Card>
        <DayEditor run={run} date={today} log={log} />
      </ScrollView>
      <TopFade />
    </View>
  )
}
