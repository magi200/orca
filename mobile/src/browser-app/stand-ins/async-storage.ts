import { createBrowserShellStorage } from '../../mobile-web-shell/browser-shell/browser-shell-storage'

type Pair = [string, string | null]

export const browserStorage = createBrowserShellStorage(readLocalStorage())
const listeners = new Set<(keys: readonly string[]) => void>()

function readLocalStorage(): Storage | null {
  try {
    return globalThis.localStorage ?? null
  } catch {
    return null
  }
}

/** Every open computer's page keeps a copy of its settings; this tells it which ones moved. */
export function onBrowserStorageWrite(listener: (keys: readonly string[]) => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function write(pairs: readonly (readonly [string, string | null])[]): Promise<void> {
  for (const [key, value] of pairs) {
    browserStorage.write(key, value)
  }
  const keys = pairs.map(([key]) => key)
  for (const listener of listeners) {
    listener(keys)
  }
  return Promise.resolve()
}

const asyncStorage = {
  getItem: (key: string) => Promise.resolve(browserStorage.read(key)),
  setItem: (key: string, value: string) => write([[key, value]]),
  removeItem: (key: string) => write([[key, null]]),
  multiGet: (keys: readonly string[]) =>
    Promise.resolve(keys.map((key): Pair => [key, browserStorage.read(key)])),
  multiSet: (pairs: readonly [string, string][]) => write(pairs),
  multiRemove: (keys: readonly string[]) => write(keys.map((key) => [key, null] as const)),
  getAllKeys: () => Promise.resolve(browserStorage.keys()),
  clear: () => write(browserStorage.keys().map((key) => [key, null] as const))
}

export default asyncStorage
