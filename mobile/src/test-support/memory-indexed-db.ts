type Step = () => void

/** Each fails one readwrite transaction: `full` stores nothing, `unconfirmed` stores it but reports a failure. */
export type MemoryIndexedDbFault = 'full' | 'unconfirmed'

/** The few IndexedDB calls the web app's device store makes, over a plain map of rows. */
export function memoryIndexedDb(
  rows: Map<string, unknown>,
  nextFault: () => MemoryIndexedDbFault | undefined = () => undefined
) {
  const name = (key: unknown) => JSON.stringify(key)
  const request = (result: unknown, started: Step[]) => {
    const made: { result: unknown; onsuccess: Step | null; onerror: null } = {
      result,
      onsuccess: null,
      onerror: null
    }
    started.push(() => made.onsuccess?.())
    return made
  }
  const transaction = (_store: string, mode?: string) => {
    const steps: Step[] = []
    const fault = mode === 'readwrite' ? nextFault() : undefined
    const before = new Map(rows)
    let aborted = false
    const made: {
      error: null
      abort: Step
      objectStore: () => unknown
      oncomplete: Step | null
      onabort: Step | null
    } = {
      error: null,
      abort: () => {
        aborted = true
      },
      oncomplete: null,
      onabort: null,
      objectStore: () => ({
        get: (key: unknown) => request(rows.get(name(key)), steps),
        getAllKeys: () =>
          request(
            [...rows.keys()].map((key): unknown => JSON.parse(key)),
            steps
          ),
        put: (value: unknown, key: unknown) => request(rows.set(name(key), value), steps),
        delete: (key: unknown) => request(rows.delete(name(key)), steps),
        clear: () => request(rows.clear(), steps)
      })
    }
    // Completes a turn after the last request, as a real one does, so a read may lead to a write.
    const run = () => {
      const step = aborted ? undefined : steps.shift()
      if (step) {
        step()
        setTimeout(run)
      } else if (aborted || fault === 'full') {
        rows.clear()
        before.forEach((value, key) => rows.set(key, value))
        made.onabort?.()
      } else if (fault === 'unconfirmed') {
        made.onabort?.()
      } else {
        made.oncomplete?.()
      }
    }
    setTimeout(run)
    return made
  }
  const database = { transaction, close: () => {}, onclose: null, onversionchange: null }
  return {
    open: () => {
      const steps: Step[] = []
      const opened = request(database, steps)
      setTimeout(() => steps[0]!())
      return opened
    }
  }
}
