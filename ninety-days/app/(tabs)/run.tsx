import { router } from 'expo-router'
import { Alert, ScrollView, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { pretty } from '../../lib/dates'
import { dayNumber, fmt, lastDate } from '../../lib/model'
import { fillSample, useRun, useToday } from '../../lib/store'
import { Big, Btn, Card, Icon, Section, TopFade } from '../../ui/kit'
import { F, useC } from '../../ui/theme'

export default function MyRun() {
  const c = useC()
  const insets = useSafeAreaInsets()
  const run = useRun()
  const today = useToday()
  if (!run) return null
  const day = Math.min(run.days, Math.max(0, dayNumber(run, today)))
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <ScrollView style={{ backgroundColor: c.bg }} contentContainerStyle={{ paddingTop: insets.top + 12, paddingHorizontal: 16, paddingBottom: 40 }}>
        <View style={{ paddingHorizontal: 4 }}>
          <Text style={{ fontSize: 15, fontWeight: '600', color: c.label2 }}>Day {day} of {run.days}</Text>
          <Big size={40}>{run.name}</Big>
          <Text style={{ fontSize: 15, color: c.label2, marginTop: 2 }}>{pretty(run.start, { month: 'long', day: 'numeric' })} to {pretty(lastDate(run), { month: 'long', day: 'numeric', year: 'numeric' })}</Text>
        </View>

        <Section title="Goals" />
        <Card style={{ gap: 12 }}>
          {run.goals.map((g, i) => (
            <View key={i} style={{ flexDirection: 'row', gap: 12 }}>
              <Text style={{ fontFamily: F.display, fontSize: 17, color: c.accent, width: 16 }}>{i + 1}</Text>
              <Text style={{ flex: 1, fontSize: 17, lineHeight: 23, color: c.label }}>{g}</Text>
            </View>
          ))}
        </Card>

        <Section title="Daily rules" />
        <Card style={{ paddingVertical: 4 }}>
          {run.rules.map((r, i) => (
            <View key={r.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderTopWidth: i ? 0.5 : 0, borderTopColor: c.sep }}>
              <Icon name={r.icon} size={20} color={c.accent} />
              <Text style={{ flex: 1, fontSize: 17, color: c.label }}>{r.title}</Text>
              <Text style={{ fontSize: 15, color: c.label2 }}>{r.kind === 'count' ? `${fmt(r.target ?? 1)} ${r.unit ?? ''}` : r.kind === 'journal' ? '3 prompts' : 'Done / not'}</Text>
            </View>
          ))}
        </Card>

        <View style={{ marginTop: 28, gap: 10 }}>
          <Btn title="Start a new 90 days" kind="soft" icon="arrow.clockwise" onPress={() => Alert.alert('Start a new 90 days?', 'This run and its grid are kept, but Today will switch to the new run.', [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Start new', onPress: () => router.push('/setup') },
          ])} />
          {__DEV__ && <Btn title="Fill past days with sample data" kind="plain" onPress={() => fillSample(run, today)} />}
        </View>
      </ScrollView>
      <TopFade />
    </View>
  )
}
