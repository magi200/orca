import { Appearance, BackHandler } from 'react-native'

type Listener = Parameters<typeof Appearance.addChangeListener>[0]

// react-native-web follows the browser's theme only; the app's own Light and Dark choices need an override.
const system = Appearance.getColorScheme.bind(Appearance)
const listenToSystem = Appearance.addChangeListener.bind(Appearance)
const listeners = new Set<Listener>()
let chosen: 'light' | 'dark' | null = null

Object.assign(Appearance, {
  getColorScheme: () => chosen ?? system(),
  setColorScheme: (next: string | null | undefined) => {
    chosen = next === 'light' || next === 'dark' ? next : null
    const colorScheme = chosen ?? system() ?? 'dark'
    for (const listener of listeners) {
      listener({ colorScheme })
    }
  },
  addChangeListener: (listener: Listener) => {
    listeners.add(listener)
    const subscription = listenToSystem(() => {
      if (chosen === null) {
        listener({ colorScheme: system() ?? 'dark' })
      }
    })
    return {
      remove: () => {
        listeners.delete(listener)
        subscription.remove()
      }
    }
  }
})

// Browsers have their own Back, which the router already follows.
Object.assign(BackHandler, { addEventListener: () => ({ remove: () => {} }) })
