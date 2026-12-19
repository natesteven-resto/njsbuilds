import { router } from 'expo-router'
import { useState } from 'react'
import { Alert, Linking, Pressable, ScrollView, Switch, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { pretty } from '../../lib/dates'
import { DEFAULT_REMINDERS, dayNumber, fmt, lastDate, round, type Reminders, type Rule, type Run } from '../../lib/model'
import { askPermission, timeLabel } from '../../lib/reminders'
import { fillSample, setReminders, updateRule, updateRun, useDB, useRun, useToday } from '../../lib/store'
import { Big, Btn, Card, Icon, Section, TopFade, tap } from '../../ui/kit'
import { AddRule, Mini } from '../../ui/RuleParts'
import { F, useC } from '../../ui/theme'

export default function MyRun() {
  const c = useC()
  const insets = useSafeAreaInsets()
  const run = useRun()
  const today = useToday()
  const [editing, setEditing] = useState(false)
  if (!run) return null
  const day = Math.min(run.days, Math.max(0, dayNumber(run, today)))
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <ScrollView style={{ backgroundColor: c.bg }} contentContainerStyle={{ paddingTop: insets.top + 12, paddingHorizontal: 16, paddingBottom: 40 }}
        automaticallyAdjustKeyboardInsets keyboardDismissMode="interactive" keyboardShouldPersistTaps="handled">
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

        <Section title="Daily rules" right={
          <Pressable accessibilityRole="button" hitSlop={10} onPress={() => { tap(); setEditing(!editing) }}>
            <Text style={{ fontSize: 15, fontWeight: '600', color: c.accent }}>{editing ? 'Done' : 'Edit'}</Text>
          </Pressable>
        } />
        <Card style={{ paddingVertical: 4 }}>
          {run.rules.map((r, i) => <RuleRow key={r.id} run={run} rule={r} first={i === 0} editing={editing} />)}
        </Card>
        {editing && (
          <>
            <Text style={{ fontSize: 13, lineHeight: 18, color: c.label2, marginTop: 8, paddingHorizontal: 4 }}>
              Changes count for every day of this run, including days already logged.
            </Text>
            <AddRule onAdd={(r) => updateRun(run.id, { rules: [...run.rules, r] })} />
          </>
        )}

        <RemindersCard />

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

function RuleRow({ run, rule, first, editing }: { run: Run; rule: Rule; first: boolean; editing: boolean }) {
  const c = useC()
  const retarget = (dir: number) => {
    tap()
    const step = rule.quick?.[0] ?? 1
    updateRule(run.id, { ...rule, target: Math.max(step, round((rule.target ?? 1) + dir * step)) })
  }
  const remove = () => {
    if (run.rules.length === 1) { Alert.alert('Keep at least one rule'); return }
    Alert.alert(`Remove “${rule.title}”?`, 'Past days will be scored without it.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => updateRun(run.id, { rules: run.rules.filter((r) => r.id !== rule.id) }) },
    ])
  }
  return (
    <View style={{ paddingVertical: 12, borderTopWidth: first ? 0 : 0.5, borderTopColor: c.sep, gap: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        {editing
          ? <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${rule.title}`} hitSlop={8} onPress={remove}><Icon name="minus.circle.fill" size={22} color="#E5484D" /></Pressable>
          : <Icon name={rule.icon} size={20} color={c.accent} />}
        <Text style={{ flex: 1, fontSize: 17, color: c.label }}>{rule.title}</Text>
        {!(editing && rule.kind === 'count') && (
          <Text style={{ fontSize: 15, color: c.label2 }}>{rule.kind === 'count' ? `${fmt(rule.target ?? 1)} ${rule.unit ?? ''}` : rule.kind === 'journal' ? '3 prompts' : 'Done / not'}</Text>
        )}
      </View>
      {editing && rule.kind === 'count' && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 34 }}>
          <Text style={{ flex: 1, fontSize: 15, color: c.label2 }}>{rule.unit ?? ''} a day</Text>
          <Mini label="–" a11y={`Lower ${rule.title} target`} onPress={() => retarget(-1)} />
          <Text style={{ fontFamily: F.displaySemi, fontSize: 17, color: c.label, minWidth: 64, textAlign: 'center' }}>{fmt(rule.target ?? 1)}</Text>
          <Mini label="+" a11y={`Raise ${rule.title} target`} onPress={() => retarget(1)} />
        </View>
      )}
    </View>
  )
}

function RemindersCard() {
  const c = useC()
  const r: Reminders = useDB().reminders ?? DEFAULT_REMINDERS
  const toggle = async (on: boolean) => {
    if (on && !(await askPermission())) {
      Alert.alert('Notifications are off', 'Turn on notifications for 90 Days in Settings to get reminders.', [
        { text: 'Not now', style: 'cancel' },
        { text: 'Open Settings', onPress: () => void Linking.openSettings() },
      ])
      return
    }
    setReminders({ ...r, on })
  }
  return (
    <>
      <Section title="Reminders" />
      <Card style={{ paddingVertical: 4 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 }}>
          <Icon name="bell.fill" size={20} color={c.accent} />
          <Text style={{ flex: 1, fontSize: 17, color: c.label }}>Daily reminders</Text>
          <Switch value={r.on} onValueChange={(v) => void toggle(v)} trackColor={{ true: c.accent }} accessibilityLabel="Daily reminders" />
        </View>
        {r.on && (
          <>
            <TimeRow label="Morning" detail="Day number and your first goal" value={r.morning} min={4 * 60} max={12 * 60} onChange={(morning) => setReminders({ ...r, morning })} />
            <TimeRow label="Evening" detail="What's still left, skipped on complete days" value={r.evening} min={16 * 60} max={23 * 60 + 45} onChange={(evening) => setReminders({ ...r, evening })} />
          </>
        )}
      </Card>
    </>
  )
}

/** Tap ‹ › to move 15 minutes, hold for an hour. */
function TimeRow({ label, detail, value, min, max, onChange }: { label: string; detail: string; value: number; min: number; max: number; onChange: (v: number) => void }) {
  const c = useC()
  const move = (d: number) => { tap(); onChange(Math.min(max, Math.max(min, value + d))) }
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10, borderTopWidth: 0.5, borderTopColor: c.sep }}>
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 17, color: c.label }}>{label}</Text>
        <Text style={{ fontSize: 13, color: c.label2, marginTop: 1 }}>{detail}</Text>
      </View>
      <Step icon="chevron.left" a11y={`${label} reminder earlier`} disabled={value <= min} onPress={() => move(-15)} onLongPress={() => move(-60)} />
      <Text style={{ fontFamily: F.displaySemi, fontSize: 17, color: c.label, minWidth: 82, textAlign: 'center' }}>{timeLabel(value)}</Text>
      <Step icon="chevron.right" a11y={`${label} reminder later`} disabled={value >= max} onPress={() => move(15)} onLongPress={() => move(60)} />
    </View>
  )
}

function Step({ icon, a11y, disabled, onPress, onLongPress }: { icon: 'chevron.left' | 'chevron.right'; a11y: string; disabled: boolean; onPress: () => void; onLongPress: () => void }) {
  const c = useC()
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={a11y} disabled={disabled} onPress={onPress} onLongPress={onLongPress} hitSlop={6}
      style={({ pressed }) => ({ width: 36, height: 36, borderRadius: 18, backgroundColor: c.inset, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.3 : pressed ? 0.6 : 1 })}>
      <Icon name={icon} size={14} color={c.label} weight="semibold" />
    </Pressable>
  )
}
