import { router } from 'expo-router'
import { useMemo, useState } from 'react'
import { KeyboardAvoidingView, Pressable, ScrollView, Text, TextInput, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { addDays, daysBetween, pretty, ymd } from '../lib/dates'
import { RUN_DAYS, STARTER, fmt, newId, round, type Rule, type Run } from '../lib/model'
import { CUSTOM_ICONS } from '../lib/symbols'
import { activeRun, startRun, useDB } from '../lib/store'
import { Big, Btn, Card, Icon, Section, tap } from '../ui/kit'
import { F, useC } from '../ui/theme'

type Pick = { rule: Rule; on: boolean }
const STEPS = ['Name', 'Goals', 'Rules', 'Ready']

/** Start a 90-day run: name and start date, 1–3 goals, the daily rules, then a last look. */
export default function Setup() {
  const c = useC()
  const insets = useSafeAreaInsets()
  const db = useDB()
  const previous = activeRun(db)
  const today = ymd()
  const [step, setStep] = useState(0)
  const [name, setName] = useState('')
  const [start, setStart] = useState(today)
  const [goals, setGoals] = useState(previous ? previous.goals : ['', '', ''])
  // Starting again keeps the last run's rules (all on); otherwise the starter list.
  const [picks, setPicks] = useState<Pick[]>(() => {
    const starter = STARTER.map(({ on, ...r }) => ({ rule: { ...r, id: newId() }, on }))
    if (!previous) return starter
    const kept = previous.rules.map((r) => ({ rule: { ...r, id: newId() }, on: true }))
    return [...kept, ...starter.filter((s) => !kept.some((k) => k.rule.title === s.rule.title)).map((s) => ({ ...s, on: false }))]
  })
  const goalList = goals.map((g) => g.trim()).filter(Boolean)
  const chosen = picks.filter((p) => p.on).map((p) => p.rule)
  const ok = [true, goalList.length > 0, chosen.length > 0, true][step]

  const leave = () => { if (router.canGoBack()) router.back(); else router.replace('/today') }
  const finish = () => {
    const run: Run = { id: newId(), name: name.trim() || 'My 90 days', start, days: RUN_DAYS, goals: goalList, rules: chosen, createdAt: Date.now() }
    startRun(run)
    leave()
  }

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: c.bg }}>
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 20, paddingHorizontal: 20, paddingBottom: 30 }}
        keyboardDismissMode="interactive" keyboardShouldPersistTaps="handled">
        <View style={{ flexDirection: 'row', gap: 6, marginBottom: 22 }}>
          {STEPS.map((s, i) => <View key={s} style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: i <= step ? c.accent : c.inset }} />)}
        </View>
        {step === 0 && <NameStep name={name} setName={setName} start={start} setStart={setStart} today={today} again={!!previous} />}
        {step === 1 && <GoalsStep goals={goals} setGoals={setGoals} />}
        {step === 2 && <RulesStep picks={picks} setPicks={setPicks} />}
        {step === 3 && <ReadyStep name={name.trim() || 'My 90 days'} start={start} goals={goalList} rules={chosen} />}
      </ScrollView>
      <View style={{ flexDirection: 'row', gap: 10, paddingHorizontal: 20, paddingTop: 12, paddingBottom: insets.bottom + 12, borderTopWidth: 0.5, borderTopColor: c.sep, backgroundColor: c.bg }}>
        {(step > 0 || previous) && <Btn title={step ? 'Back' : 'Cancel'} kind="soft" style={{ flex: 1 }} onPress={() => step ? setStep(step - 1) : leave()} />}
        <Btn title={step < 3 ? 'Next' : start < today ? `Start on day ${daysBetween(start, today) + 1}` : start > today ? 'Start' : 'Start day 1'} disabled={!ok} style={{ flex: 2 }} onPress={() => step === 3 ? finish() : setStep(step + 1)} />
      </View>
    </KeyboardAvoidingView>
  )
}

function Title({ title, body }: { title: string; body: string }) {
  const c = useC()
  return (
    <View style={{ gap: 8, marginBottom: 20 }}>
      <Big size={34}>{title}</Big>
      <Text style={{ fontSize: 17, lineHeight: 24, color: c.label2 }}>{body}</Text>
    </View>
  )
}

function Field(props: React.ComponentProps<typeof TextInput>) {
  const c = useC()
  return <TextInput placeholderTextColor={c.label3} {...props} style={[{ backgroundColor: c.card, borderRadius: 16, paddingHorizontal: 16, paddingVertical: 15, fontSize: 18, color: c.label }, props.style]} />
}

function NameStep({ name, setName, start, setStart, today, again }: { name: string; setName: (s: string) => void; start: string; setStart: (s: string) => void; today: string; again: boolean }) {
  const c = useC()
  const offset = daysBetween(today, start)
  const when = offset === 0 ? 'Today' : offset === 1 ? 'Tomorrow' : offset === -1 ? 'Yesterday' : pretty(start, { weekday: 'short', month: 'short', day: 'numeric' })
  // Tap moves a day, long-press a week; day 1 stays within the last 90 days and the next 30.
  const move = (n: number) => { tap(); setStart(addDays(today, Math.max(-(RUN_DAYS - 1), Math.min(30, offset + n)))) }
  return (
    <>
      <Title title={again ? 'The next 90 days' : 'Your next 90 days'} body="Pick a few goals and the daily rules that get you there. Check them off every day for 90 days." />
      <Section title="Name this run" />
      <Field value={name} onChangeText={setName} placeholder="Spring reset" returnKeyType="done" accessibilityLabel="Name this run" />
      <Section title="Day 1" />
      <Card style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 10 }}>
        <Arrow icon="chevron.left" label="A day earlier" onPress={() => move(-1)} onLongPress={() => move(-7)} disabled={offset <= -(RUN_DAYS - 1)} />
        <View style={{ flex: 1, alignItems: 'center' }}>
          <Text style={{ fontFamily: F.displaySemi, fontSize: 22, color: c.label }}>{when}</Text>
          <Text style={{ fontSize: 13, color: c.label2, marginTop: 2 }}>Ends {pretty(addDays(start, RUN_DAYS - 1), { month: 'short', day: 'numeric', year: 'numeric' })}</Text>
        </View>
        <Arrow icon="chevron.right" label="A day later" onPress={() => move(1)} onLongPress={() => move(7)} disabled={offset >= 30} />
      </Card>
      <Text style={{ fontSize: 13, color: c.label3, marginTop: 8, paddingHorizontal: 4 }}>Already started on paper? Move day 1 back. Hold an arrow to move a week.</Text>
    </>
  )
}

function Arrow({ icon, label, onPress, onLongPress, disabled }: { icon: 'chevron.left' | 'chevron.right'; label: string; onPress: () => void; onLongPress: () => void; disabled?: boolean }) {
  const c = useC()
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={onPress} onLongPress={onLongPress} hitSlop={8}
      style={({ pressed }) => ({ width: 48, height: 48, borderRadius: 24, backgroundColor: c.inset, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.3 : pressed ? 0.6 : 1 })}>
      <Icon name={icon} size={18} color={c.label} weight="bold" />
    </Pressable>
  )
}

function GoalsStep({ goals, setGoals }: { goals: string[]; setGoals: (g: string[]) => void }) {
  const hints = ['Lose 15 pounds', 'Run a 10K without stopping', 'Read 6 books']
  return (
    <>
      <Title title="Your goals" body="Write one to three things you want to be true on day 90. Make them specific enough that you’ll know." />
      <View style={{ gap: 10 }}>
        {[0, 1, 2].map((i) => (
          <Field key={i} value={goals[i] ?? ''} placeholder={hints[i]} accessibilityLabel={`Goal ${i + 1}`} multiline
            onChangeText={(t) => setGoals(goals.map((g, j) => (j === i ? t : g)))} />
        ))}
      </View>
    </>
  )
}

function RulesStep({ picks, setPicks }: { picks: Pick[]; setPicks: (p: Pick[]) => void }) {
  const c = useC()
  const toggle = (id: string) => { tap(); setPicks(picks.map((p) => (p.rule.id === id ? { ...p, on: !p.on } : p))) }
  const retarget = (id: string, dir: number) => {
    tap()
    setPicks(picks.map((p) => {
      if (p.rule.id !== id) return p
      const step = p.rule.quick?.[0] ?? 1
      return { ...p, rule: { ...p.rule, target: Math.max(step, round((p.rule.target ?? 1) + dir * step)) } }
    }))
  }
  return (
    <>
      <Title title="Daily rules" body="Things you’ll do (or not do) every day. A day counts when every rule is done, so pick what you can keep for 90 days." />
      <View style={{ gap: 8 }}>
        {picks.map(({ rule, on }) => (
          <View key={rule.id} style={{ backgroundColor: c.card, borderRadius: 18, opacity: on ? 1 : 0.75 }}>
            <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={rule.title} onPress={() => toggle(rule.id)}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 }}>
              <Icon name={rule.icon} size={20} color={on ? c.accent : c.label3} />
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 17, fontWeight: '600', color: c.label }}>{rule.title}</Text>
                <Text style={{ fontSize: 13, color: c.label2, marginTop: 1 }}>{rule.kind === 'count' ? `${fmt(rule.target ?? 1)} ${rule.unit ?? ''} a day` : rule.kind === 'journal' ? 'Three short prompts' : 'Done or not'}</Text>
              </View>
              <View style={{ width: 28, height: 28, borderRadius: 14, borderWidth: on ? 0 : 2, borderColor: c.label3, backgroundColor: on ? c.accent : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
                {on && <Icon name="checkmark" size={15} color="#fff" weight="bold" />}
              </View>
            </Pressable>
            {on && rule.kind === 'count' && (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingBottom: 14, marginTop: -4 }}>
                <Text style={{ flex: 1, fontSize: 15, color: c.label2 }}>Daily target</Text>
                <Mini label="–" a11y={`Lower ${rule.title} target`} onPress={() => retarget(rule.id, -1)} />
                <Text style={{ fontFamily: F.displaySemi, fontSize: 17, color: c.label, minWidth: 64, textAlign: 'center' }}>{fmt(rule.target ?? 1)}</Text>
                <Mini label="+" a11y={`Raise ${rule.title} target`} onPress={() => retarget(rule.id, 1)} />
              </View>
            )}
          </View>
        ))}
      </View>
      <AddRule onAdd={(r) => setPicks([...picks, { rule: r, on: true }])} />
    </>
  )
}

function Mini({ label, a11y, onPress }: { label: string; a11y: string; onPress: () => void }) {
  const c = useC()
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={a11y} onPress={onPress} hitSlop={6}
      style={({ pressed }) => ({ width: 40, height: 36, borderRadius: 10, backgroundColor: c.inset, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
      <Text style={{ fontFamily: F.displaySemi, fontSize: 18, color: c.label }}>{label}</Text>
    </Pressable>
  )
}

function AddRule({ onAdd }: { onAdd: (r: Rule) => void }) {
  const c = useC()
  const [title, setTitle] = useState('')
  const [count, setCount] = useState(false)
  const [target, setTarget] = useState('')
  const [unit, setUnit] = useState('')
  const n = Number(target.replace(',', '.'))
  const ok = title.trim() && (!count || n > 0)
  const add = () => {
    const step = n >= 10 ? Math.max(1, Math.round(n / 10)) : n >= 2 ? 1 : round(n / 4)
    onAdd(count
      ? { id: newId(), title: title.trim(), kind: 'count', icon: 'number', target: n, unit: unit.trim() || 'times', quick: [step, Math.max(step, Math.round(n / 4))].filter((v, i, a) => a.indexOf(v) === i) }
      : { id: newId(), title: title.trim(), kind: 'check', icon: CUSTOM_ICONS[0] })
    setTitle(''); setTarget(''); setUnit('')
  }
  return (
    <>
      <Section title="Add your own" />
      <Card style={{ gap: 10 }}>
        <Field value={title} onChangeText={setTitle} placeholder="No sugar after dinner" accessibilityLabel="New rule" style={{ backgroundColor: c.inset }} />
        <View style={{ flexDirection: 'row', backgroundColor: c.inset, borderRadius: 12, padding: 3 }}>
          {[false, true].map((v) => (
            <Pressable key={String(v)} accessibilityRole="button" accessibilityState={{ selected: count === v }} onPress={() => { tap(); setCount(v) }}
              style={{ flex: 1, paddingVertical: 9, borderRadius: 10, alignItems: 'center', backgroundColor: count === v ? c.card : 'transparent' }}>
              <Text style={{ fontSize: 15, fontWeight: '600', color: count === v ? c.label : c.label2 }}>{v ? 'A number' : 'Done or not'}</Text>
            </Pressable>
          ))}
        </View>
        {count && (
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Field value={target} onChangeText={setTarget} placeholder="Target" keyboardType="decimal-pad" accessibilityLabel="Daily target" style={{ flex: 1, backgroundColor: c.inset }} />
            <Field value={unit} onChangeText={setUnit} placeholder="Unit, e.g. minutes" accessibilityLabel="Unit" style={{ flex: 1.4, backgroundColor: c.inset }} />
          </View>
        )}
        <Btn title="Add rule" icon="plus" kind="soft" disabled={!ok} onPress={add} />
      </Card>
    </>
  )
}

function ReadyStep({ name, start, goals, rules }: { name: string; start: string; goals: string[]; rules: Rule[] }) {
  const c = useC()
  const summary = useMemo(() => rules.map((r) => r.kind === 'count' ? `${r.title}: ${fmt(r.target ?? 1)} ${r.unit ?? ''}` : r.title), [rules])
  return (
    <>
      <Title title={name} body={`${pretty(start, { month: 'long', day: 'numeric' })} to ${pretty(addDays(start, RUN_DAYS - 1), { month: 'long', day: 'numeric', year: 'numeric' })}. Every day, every rule.`} />
      <Section title="Goals" />
      <Card style={{ gap: 10 }}>
        {goals.map((g, i) => <Text key={i} style={{ fontSize: 17, lineHeight: 23, color: c.label }}><Text style={{ fontFamily: F.display, color: c.accent }}>{i + 1}  </Text>{g}</Text>)}
      </Card>
      <Section title={`${rules.length} daily rules`} />
      <Card style={{ gap: 10 }}>
        {summary.map((s, i) => (
          <View key={i} style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
            <Icon name={rules[i].icon} size={18} color={c.accent} />
            <Text style={{ fontSize: 17, color: c.label }}>{s}</Text>
          </View>
        ))}
      </Card>
    </>
  )
}
