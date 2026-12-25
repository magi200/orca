import type {
  PageBackConsumer,
  PageBackHold
} from '../mobile-web-shell/bridge/page-lifecycle/page-back-consumers'

type Guard = { consumer: PageBackConsumer; scope: string | null }

// Open sheets and unsaved edits take Back before the screen under them leaves.
const guards: Guard[] = []

export function holdBackGuard(consumer: PageBackConsumer, hold?: PageBackHold): () => void {
  if (hold?.placement === 'default-pop') {
    return () => {}
  }
  const guard = { consumer, scope: hold?.scope ?? null }
  guards.push(guard)
  return () => {
    const index = guards.indexOf(guard)
    if (index !== -1) {
      guards.splice(index, 1)
    }
  }
}

export function screenIsGuarded(routeKey: string): boolean {
  return guards.some((guard) => guard.scope === routeKey)
}

/** Gives a finished swipe to the newest guard of the screen; false when all of them declined. */
export function pressBackGuard(routeKey: string): boolean {
  return guards.toReversed().some((guard) => guard.scope === routeKey && guard.consumer())
}
