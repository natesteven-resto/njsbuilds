import * as Haptics from 'expo-haptics'
import { SymbolView, type SFSymbol } from 'expo-symbols'
import type { ReactNode } from 'react'
import { Pressable, Text, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { F, useC } from './theme'

export const tap = () => { void Haptics.selectionAsync() }
export const thud = () => { void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium) }
export const cheer = () => { void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success) }

export function Icon({ name, size = 20, color, weight = 'medium' }: { name: SFSymbol; size?: number; color?: string; weight?: 'regular' | 'medium' | 'semibold' | 'bold' }) {
  const c = useC()
  return <SymbolView name={name} size={size} tintColor={color ?? c.label2} weight={weight} resizeMode="scaleAspectFit" style={{ width: size, height: size }} />
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const c = useC()
  return <View style={[{ backgroundColor: c.card, borderRadius: 20, padding: 16 }, style]}>{children}</View>
}

export function Section({ title, right }: { title: string; right?: ReactNode }) {
  const c = useC()
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 26, marginBottom: 10, paddingHorizontal: 4 }}>
      <Text style={{ flex: 1, fontSize: 13, fontWeight: '700', letterSpacing: 0.8, textTransform: 'uppercase', color: c.label2 }}>{title}</Text>
      {right}
    </View>
  )
}

export function Big({ children, size = 34, style }: { children: ReactNode; size?: number; style?: StyleProp<TextStyle> }) {
  const c = useC()
  return <Text style={[{ fontFamily: F.display, fontSize: size, color: c.label, letterSpacing: -0.5 }, style]}>{children}</Text>
}

export function Btn({ title, onPress, kind = 'primary', icon, disabled, style }: { title: string; onPress: () => void; kind?: 'primary' | 'soft' | 'plain' | 'danger'; icon?: SFSymbol; disabled?: boolean; style?: StyleProp<ViewStyle> }) {
  const c = useC()
  const bg = { primary: c.accent, soft: c.inset, plain: 'transparent', danger: 'transparent' }[kind]
  const fg = { primary: c.onAccent, soft: c.label, plain: c.accent, danger: '#E5484D' }[kind]
  return (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={() => { tap(); onPress() }}
      style={({ pressed }) => [{ minHeight: 54, borderRadius: 16, backgroundColor: bg, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 18, opacity: disabled ? 0.4 : pressed ? 0.75 : 1 }, style]}>
      {icon && <Icon name={icon} size={18} color={fg} weight="semibold" />}
      <Text style={{ fontSize: 17, fontWeight: '600', color: fg }}>{title}</Text>
    </Pressable>
  )
}

export function Bar({ value, color, height = 6 }: { value: number; color?: string; height?: number }) {
  const c = useC()
  return (
    <View style={{ height, borderRadius: height / 2, backgroundColor: c.inset, overflow: 'hidden' }}>
      <View style={{ width: `${Math.round(Math.min(1, value) * 100)}%`, height, borderRadius: height / 2, backgroundColor: color ?? c.accent }} />
    </View>
  )
}

/** Covers the status bar area so content scrolling underneath doesn't collide with the clock. */
export function TopFade() {
  const c = useC()
  const { top } = useSafeAreaInsets()
  return <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: top, backgroundColor: c.bg, opacity: 0.96 }} />
}
