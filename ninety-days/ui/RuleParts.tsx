import { useState } from 'react'
import { Pressable, Text, TextInput, View } from 'react-native'
import { newId, round, type Rule } from '../lib/model'
import { CUSTOM_ICONS } from '../lib/symbols'
import { Btn, Card, Section, tap } from './kit'
import { F, useC } from './theme'

export function Field(props: React.ComponentProps<typeof TextInput>) {
  const c = useC()
  return <TextInput placeholderTextColor={c.label3} {...props} style={[{ backgroundColor: c.card, borderRadius: 16, paddingHorizontal: 16, paddingVertical: 15, fontSize: 18, color: c.label }, props.style]} />
}

export function Mini({ label, a11y, onPress }: { label: string; a11y: string; onPress: () => void }) {
  const c = useC()
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={a11y} onPress={onPress} hitSlop={6}
      style={({ pressed }) => ({ width: 40, height: 36, borderRadius: 10, backgroundColor: c.inset, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
      <Text style={{ fontFamily: F.displaySemi, fontSize: 18, color: c.label }}>{label}</Text>
    </Pressable>
  )
}

export function AddRule({ onAdd }: { onAdd: (r: Rule) => void }) {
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
