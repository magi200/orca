type Step = () => void

/** The few IndexedDB calls the web app's device store makes, over a plain map of rows. */
export function memoryIndexedDb(rows: Map<string, unknown>) {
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
  const transaction = () => {
    const steps: Step[] = []
    const made: { objectStore: () => unknown; oncomplete: Step | null; onabort: null } = {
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
      const step = steps.shift()
      if (step) {
        step()
        setTimeout(run)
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
