// Rows whose last save was refused, so the app can say that text is only on screen.
let unsaved: readonly string[] = []
const listeners = new Set<() => void>()

export const unsavedDraftRows = {
  read: (): readonly string[] => unsaved,
  subscribe: (listener: () => void) => {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  },
  mark: (key: string, failed: boolean): void => {
    if (unsaved.includes(key) === failed) {
      return
    }
    unsaved = failed ? [...unsaved, key] : unsaved.filter((other) => other !== key)
    listeners.forEach((listener) => listener())
  }
}
