import { useColorScheme } from 'react-native'

const light = {
  dark: false,
  bg: '#F4F1EC', card: '#FFFFFF', inset: '#ECE8E1', label: '#15161A', label2: '#5D5F66', label3: '#9C9EA5', sep: '#DEDAD2',
  accent: '#E8461F', accentSoft: '#FCE3DA', onAccent: '#FFFFFF',
  done: '#1F9D5B', doneSoft: '#DDF2E6', partial: '#E3A21A', partialSoft: '#FBEFD0', missed: '#D9D4CB', future: '#ECE8E1',
}
const dark: typeof light = {
  dark: true,
  bg: '#0E0F12', card: '#18191E', inset: '#22242A', label: '#F2F2F4', label2: '#A2A4AC', label3: '#62656E', sep: '#2A2C33',
  accent: '#FF5A36', accentSoft: '#3A1B12', onAccent: '#FFFFFF',
  done: '#34C77B', doneSoft: '#12301F', partial: '#F2B53A', partialSoft: '#36290D', missed: '#33353D', future: '#1E2025',
}
export type Palette = typeof light
export function useC(): Palette { return useColorScheme() === 'dark' ? dark : light }

/** Space Grotesk for numbers and headings; the system font for everything you read. */
export const F = { display: 'SpaceGrotesk_700Bold', displayMed: 'SpaceGrotesk_500Medium', displaySemi: 'SpaceGrotesk_600SemiBold' }
