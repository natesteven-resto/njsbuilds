import { Tabs } from 'expo-router'
import type { SFSymbol } from 'expo-symbols'
import { Icon } from '../../ui/kit'
import { useC } from '../../ui/theme'

const icon = (off: SFSymbol, on: SFSymbol) => ({ focused, color }: { focused: boolean; color: string }) => <Icon name={focused ? on : off} size={24} color={color} />

export default function TabsLayout() {
  const c = useC()
  return (
    <Tabs screenOptions={{ headerShown: false, tabBarActiveTintColor: c.accent, tabBarInactiveTintColor: c.label3, tabBarStyle: { backgroundColor: c.card, borderTopColor: c.sep } }}>
      <Tabs.Screen name="today" options={{ title: 'Today', tabBarIcon: icon('checkmark.circle', 'checkmark.circle.fill') }} />
      <Tabs.Screen name="progress" options={{ title: 'Progress', tabBarIcon: icon('square.grid.3x3', 'square.grid.3x3.fill') }} />
      <Tabs.Screen name="run" options={{ title: 'My 90', tabBarIcon: icon('flag', 'flag.fill') }} />
    </Tabs>
  )
}
