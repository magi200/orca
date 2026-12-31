import { readBrowserKeyboardInset } from '../mobile-web-shell/browser-shell/browser-shell-geometry'

// iOS tells a page the keyboard's height only once it has finished rising, and scrolls the page to the
// field meanwhile. Its height rarely changes, so the last one moves the composer as the field is tapped.
const HEIGHT_KEY = 'orca.mobileWeb.keyboardHeight'
const PREDICTION_MS = 700
const MIN_KEYBOARD = 120

const listeners = new Set<(height: number) => void>()
let height = 0
let predicted = false
let predictionTimer: ReturnType<typeof setTimeout> | undefined

const orientationKey = () =>
  `${HEIGHT_KEY}.${window.innerWidth > window.innerHeight ? 'wide' : 'tall'}`

function rememberedHeight(): number {
  try {
    return Number(localStorage.getItem(orientationKey())) || 0
  } catch {
    return 0
  }
}

function remember(next: number): void {
  try {
    localStorage.setItem(orientationKey(), String(next))
  } catch {
    // Without storage the composer waits for iOS each time.
  }
}

function publish(next: number): void {
  if (next === height) {
    return
  }
  height = next
  for (const listener of listeners) {
    listener(next)
  }
}

function predict(next: number): void {
  clearTimeout(predictionTimer)
  predicted = true
  publish(next)
  // A hardware keyboard never raises the soft one, so a wrong guess is taken back.
  predictionTimer = setTimeout(() => {
    endPrediction()
    measure()
  }, PREDICTION_MS)
}

function endPrediction(): void {
  predicted = false
  clearTimeout(predictionTimer)
}

function measure(): void {
  const viewport = window.visualViewport
  if (viewport && viewport.offsetTop > 0 && (viewport.scale ?? 1) === 1) {
    window.scrollTo(0, 0)
  }
  const measured = readBrowserKeyboardInset()
  // Until the keyboard has moved, Safari still reports where it was.
  if (predicted && (height === 0) !== (measured === 0)) {
    return
  }
  endPrediction()
  if (measured >= MIN_KEYBOARD) {
    remember(measured)
  }
  publish(measured)
}

const NOT_TYPED = /^(?:button|checkbox|color|file|hidden|image|radio|range|reset|submit)$/

function takesKeyboard(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      (target instanceof HTMLTextAreaElement && !target.readOnly) ||
      (target instanceof HTMLInputElement && !target.readOnly && !NOT_TYPED.test(target.type))) &&
    target.inputMode !== 'none'
  )
}

const softKeyboardDevice = () =>
  /iP(?:hone|ad|od)/.test(navigator.userAgent) && window.matchMedia('(pointer: coarse)').matches

export function startBrowserKeyboard(): void {
  window.addEventListener('resize', measure)
  window.visualViewport?.addEventListener('resize', measure)
  window.visualViewport?.addEventListener('scroll', measure)
  document.addEventListener('focusin', (event) => {
    if (height > 0 || !takesKeyboard(event.target) || !softKeyboardDevice()) {
      return
    }
    const expected = rememberedHeight()
    if (expected === 0) {
      return
    }
    predict(expected)
  })
  document.addEventListener('focusout', (event) => {
    if (height > 0 && softKeyboardDevice() && !takesKeyboard(event.relatedTarget)) {
      predict(0)
    }
  })
}

export const browserKeyboard = {
  read: () => height,
  // VisualViewport reports the inset without animation timing.
  motionMs: () => undefined,
  move: () => undefined,
  subscribe: (listener: (height: number) => void) => {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }
}
