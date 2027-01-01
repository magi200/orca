const quietHours = { start: 3, end: 6 }
const minute = 60_000

type QuietWork =
  | boolean
  | 'agents-unavailable'
  | 'agent'
  | 'automation-running'
  | 'automation-due'
  | 'automation-retry'
  | 'automation-deadline'
  | 'automation-scheduled'

export function createQuietActivity() {
  let lastInput = -Infinity
  let busy: ((until: number) => QuietWork) | undefined
  let report: ((reason: string) => void) | undefined
  let previous: string | undefined

  function observeUpdateWork(
    read: (until: number) => QuietWork,
    onDeferred?: (reason: string) => void
  ): void {
    busy = read
    report = onDeferred
  }

  function noteClientInput(): void {
    lastInput = performance.now()
  }

  function blocker(otherWork: () => boolean): string | undefined {
    try {
      const hour = new Date().getHours()
      const { start, end } = quietHours
      const inside = start < end ? hour >= start && hour < end : hour >= start || hour < end
      if (!inside) {
        return 'outside-hours'
      }
      if (!busy) {
        return 'unavailable'
      }
      if (performance.now() - lastInput < 10 * minute) {
        return 'recent-input'
      }
      const work = busy(Date.now() + 5 * minute)
      if (work !== false) {
        return typeof work === 'string' ? work : 'work'
      }
      return otherWork() === false ? undefined : 'chat-or-terminal-work'
    } catch {
      return 'unavailable'
    }
  }

  function shouldWaitForQuiet(otherWork: () => boolean): boolean {
    const reason = blocker(otherWork)
    if (reason && reason !== previous) {
      report?.(reason)
    }
    previous = reason
    return reason !== undefined
  }

  return { observeUpdateWork, noteClientInput, shouldWaitForQuiet }
}

export const { observeUpdateWork, noteClientInput, shouldWaitForQuiet } = createQuietActivity()
