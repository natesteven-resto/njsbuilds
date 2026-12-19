import { Pressable, Text, TextInput, View } from 'react-native'
import { JOURNAL_PROMPTS, fmt, ruleDone, ruleFraction, type DayLog, type Rule, type Run } from '../lib/model'
import { addCount, setJournal, toggleCheck } from '../lib/store'
import { Bar, Icon, Section, cheer, tap } from './kit'
import { F, useC } from './theme'

/** The rules and journal for one day. Today's screen and the day detail sheet both use it. */
export function DayEditor({ run, date, log }: { run: Run; date: string; log: DayLog | undefined }) {
  const rules = run.rules.filter((r) => r.kind !== 'journal')
  const journal = run.rules.find((r) => r.kind === 'journal')
  // A haptic "success" when the tap that finishes the day lands.
  const finishes = (rule: Rule) => run.rules.every((r) => r.id === rule.id || ruleDone(r, log))
  return (
    <View>
      <View style={{ gap: 10 }}>
        {rules.map((r) => r.kind === 'check'
          ? <CheckRow key={r.id} rule={r} done={ruleDone(r, log)} onPress={() => { if (!ruleDone(r, log) && finishes(r)) cheer(); else tap(); toggleCheck(run.id, date, r.id) }} />
          : <CountRow key={r.id} rule={r} log={log} onAdd={(n) => {
            const after = (log?.counts[r.id] ?? 0) + n
            if (n > 0 && !ruleDone(r, log) && after >= (r.target ?? 1) && finishes(r)) cheer(); else tap()
            addCount(run.id, date, r.id, n)
          }} />)}
      </View>
      <JournalBox run={run} date={date} log={log} rule={journal} />
    </View>
  )
}

function CheckRow({ rule, done, onPress }: { rule: Rule; done: boolean; onPress: () => void }) {
  const c = useC()
  return (
    <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: done }} accessibilityLabel={rule.title} onPress={onPress}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 72, paddingHorizontal: 16, borderRadius: 20, backgroundColor: done ? c.doneSoft : c.card, transform: [{ scale: pressed ? 0.98 : 1 }] })}>
      <RuleIcon rule={rule} done={done} />
      <Text style={{ flex: 1, fontSize: 18, fontWeight: '600', color: c.label }}>{rule.title}</Text>
      <View style={{ width: 34, height: 34, borderRadius: 17, borderWidth: done ? 0 : 2.5, borderColor: c.label3, backgroundColor: done ? c.done : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
        {done && <Icon name="checkmark" size={18} color="#fff" weight="bold" />}
      </View>
    </Pressable>
  )
}

function CountRow({ rule, log, onAdd }: { rule: Rule; log: DayLog | undefined; onAdd: (n: number) => void }) {
  const c = useC()
  const value = log?.counts[rule.id] ?? 0
  const done = ruleDone(rule, log)
  const quick = rule.quick ?? [1]
  return (
    <View style={{ borderRadius: 20, padding: 16, gap: 12, backgroundColor: done ? c.doneSoft : c.card }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <RuleIcon rule={rule} done={done} />
        <Text style={{ flex: 1, fontSize: 18, fontWeight: '600', color: c.label }}>{rule.title}</Text>
        <Text accessibilityLabel={`${fmt(value)} of ${fmt(rule.target ?? 1)} ${rule.unit ?? ''}`} style={{ fontFamily: F.displaySemi, fontSize: 20, color: done ? c.done : c.label }}>
          {fmt(value)}<Text style={{ fontSize: 15, color: c.label2 }}> / {fmt(rule.target ?? 1)} {rule.unit}</Text>
        </Text>
      </View>
      <Bar value={ruleFraction(rule, log)} color={done ? c.done : c.accent} />
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Step label="–" a11y={`Take away ${fmt(quick[0])} ${rule.unit ?? ''}`} onPress={() => onAdd(-quick[0])} disabled={value <= 0} />
        {quick.map((q) => <Step key={q} label={`+${amount(q, rule.unit)}`} a11y={`Add ${fmt(q)} ${rule.unit ?? ''}`} onPress={() => onAdd(q)} grow />)}
      </View>
    </View>
  )
}

/** Short labels for quick-add buttons: liters under 1 read as ml, other short units ride along. */
function amount(q: number, unit?: string) {
  if (unit === 'L' && q < 1) return `${Math.round(q * 1000)} ml`
  if (unit && unit.length <= 2) return `${fmt(q)} ${unit}`
  return fmt(q)
}

function Step({ label, a11y, onPress, grow, disabled }: { label: string; a11y: string; onPress: () => void; grow?: boolean; disabled?: boolean }) {
  const c = useC()
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={a11y} disabled={disabled} onPress={onPress}
      style={({ pressed }) => ({ flex: grow ? 1 : undefined, width: grow ? undefined : 56, height: 48, borderRadius: 14, backgroundColor: c.inset, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.4 : pressed ? 0.6 : 1 })}>
      <Text style={{ fontFamily: F.displaySemi, fontSize: 19, color: c.label }}>{label}</Text>
    </Pressable>
  )
}

function RuleIcon({ rule, done }: { rule: Rule; done: boolean }) {
  const c = useC()
  return (
    <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: done ? c.done : c.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
      <Icon name={rule.icon} size={21} color={done ? '#fff' : c.accent} weight="semibold" />
    </View>
  )
}

function JournalBox({ run, date, log, rule }: { run: Run; date: string; log: DayLog | undefined; rule: Rule | undefined }) {
  const c = useC()
  const done = rule ? ruleDone(rule, log) : false
  return (
    <>
      <Section title="Journal" right={rule && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          {done && <Icon name="checkmark.circle.fill" size={16} color={c.done} />}
          <Text style={{ fontSize: 13, fontWeight: '600', color: done ? c.done : c.label3 }}>{done ? 'Done' : 'Answer all three'}</Text>
        </View>
      )} />
      <View style={{ borderRadius: 20, backgroundColor: c.card, overflow: 'hidden' }}>
        {JOURNAL_PROMPTS.map((p, i) => (
          <View key={p.key} style={{ paddingHorizontal: 16, paddingTop: 14, paddingBottom: 12, borderTopWidth: i ? 0.5 : 0, borderTopColor: c.sep }}>
            <Text style={{ fontSize: 13, fontWeight: '600', color: c.label2, marginBottom: 4 }}>{p.label}</Text>
            <TextInput value={log?.journal?.[p.key] ?? ''} onChangeText={(t) => setJournal(run.id, date, p.key, t)}
              placeholder={p.hint} placeholderTextColor={c.label3} multiline accessibilityLabel={p.label}
              style={{ fontSize: 17, lineHeight: 23, color: c.label, minHeight: 26, paddingVertical: 2 }} />
          </View>
        ))}
      </View>
    </>
  )
}
