import { SpaceGrotesk_500Medium, SpaceGrotesk_600SemiBold, SpaceGrotesk_700Bold, useFonts } from '@expo-google-fonts/space-grotesk'
import { DarkTheme, DefaultTheme, ThemeProvider } from '@react-navigation/native'
import { Stack } from 'expo-router'
import * as SplashScreen from 'expo-splash-screen'
import { StatusBar } from 'expo-status-bar'
import { useEffect, useState } from 'react'
import { syncReminders } from '../lib/reminders'
import { loadDB, useDB, useRun, useToday } from '../lib/store'
import { useC } from '../ui/theme'

void SplashScreen.preventAutoHideAsync()

export default function Root() {
  const c = useC()
  const [fonts] = useFonts({ SpaceGrotesk_500Medium, SpaceGrotesk_600SemiBold, SpaceGrotesk_700Bold })
  const [loaded, setLoaded] = useState(false)
  useEffect(() => { void loadDB().then(() => setLoaded(true)) }, [])
  const ready = fonts && loaded
  useEffect(() => { if (ready) void SplashScreen.hideAsync() }, [ready])
  const hasRun = !!useRun()
  const db = useDB()
  const today = useToday()
  // Keep scheduled reminders in step with the data (the evening one lists what's left).
  useEffect(() => {
    if (!loaded) return
    const t = setTimeout(() => { void syncReminders(db) }, 1500)
    return () => clearTimeout(t)
  }, [db, today, loaded])
  if (!ready) return null
  const base = c.dark ? DarkTheme : DefaultTheme
  return (
    <ThemeProvider value={{ ...base, colors: { ...base.colors, background: c.bg, card: c.bg, text: c.label, primary: c.accent, border: c.sep } }}>
      <StatusBar style={c.dark ? 'light' : 'dark'} />
      <Stack screenOptions={{ contentStyle: { backgroundColor: c.bg } }}>
        <Stack.Screen name="index" options={{ headerShown: false, animation: 'none' }} />
        <Stack.Protected guard={hasRun}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="day/[date]" options={{ presentation: 'modal', title: '' }} />
        </Stack.Protected>
        <Stack.Screen name="setup" options={{ headerShown: false, presentation: hasRun ? 'modal' : 'card', animation: hasRun ? 'default' : 'none', gestureEnabled: hasRun }} />
      </Stack>
    </ThemeProvider>
  )
}
