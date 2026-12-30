const quietHours = { start: 3, end: 6 }
const minute = 60_000

export function createQuietActivity() {
  let lastInput = -Infinity
  let busy: ((until: number) => boolean) | undefined

  function observeUpdateWork(read: (until: number) => boolean): void {
    busy = read
  }

  function noteClientInput(): void {
    lastInput = performance.now()
  }

  function shouldWaitForQuiet(otherWork: () => boolean): boolean {
    try {
      const hour = new Date().getHours()
      const { start, end } = quietHours
      const inside = start < end ? hour >= start && hour < end : hour >= start || hour < end
      return (
        !inside ||
        !busy ||
        performance.now() - lastInput < 10 * minute ||
        busy(Date.now() + 5 * minute) !== false ||
        otherWork() !== false
      )
    } catch {
      return true
    }
  }

  return { observeUpdateWork, noteClientInput, shouldWaitForQuiet }
}

export const { observeUpdateWork, noteClientInput, shouldWaitForQuiet } = createQuietActivity()
