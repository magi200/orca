import * as z from 'zod'
import { lazyZodSchema } from '../../../../src/shared/schema/lazy-zod-schema'
import type { HostOrcaRestartImpact } from '../../host-screen/identity/updates/host-orca-update'
import { browserStorage } from '../stand-ins/async-storage'

/** Several steps and a slow download fit in it; an older plan is not carried on. */
export const PLAN_LASTS_MS = 30 * 60_000

export type AcceptedImpact = Exclude<HostOrcaRestartImpact, { state: 'loading' }>

const nothing = z.null()
const Plan = lazyZodSchema(() =>
  z.object({
    name: z.string(),
    startedAt: z.number(),
    accepted: z.union([
      z.object({ state: z.literal('unknown') }),
      z.object({
        state: z.literal('ready'),
        impact: z.object({
          chats: z.array(
            z.object({ sessionId: z.string(), agent: nothing, worktreeId: nothing, title: nothing })
          ),
          terminalPtyIds: z.array(z.string()),
          plainSshTerminals: z.array(z.object({ targetId: z.string(), label: nothing }))
        })
      })
    ]),
    asked: z.array(z.object({ version: z.string(), at: z.number() }))
  })
)

/** What the person agreed to with Update: what may stop, and which versions were already asked for. */
export type ComputerUpdatePlan = z.output<typeof Plan>

// The key names the computer, so signing out or losing the computer erases the plan and ends the update.
const keyOf = (hostId: string) => `browser-app:computer-update:${hostId}`

export const planExists = (hostId: string): boolean => browserStorage.read(keyOf(hostId)) !== null

export function readPlan(hostId: string): ComputerUpdatePlan | null {
  try {
    const plan = Plan.parse(JSON.parse(browserStorage.read(keyOf(hostId)) ?? 'null'))
    return Date.now() - plan.startedAt < PLAN_LASTS_MS ? plan : null
  } catch {
    return null
  }
}

export function writePlan(hostId: string, plan: ComputerUpdatePlan | null): void {
  browserStorage.write(keyOf(hostId), plan && JSON.stringify(plan))
}

export function newPlan(name: string, accepted: AcceptedImpact): ComputerUpdatePlan {
  return {
    name,
    startedAt: Date.now(),
    asked: [],
    // Only what tells a chat apart is kept, never its title.
    accepted:
      accepted.state === 'unknown'
        ? { state: 'unknown' }
        : {
            state: 'ready',
            impact: {
              chats: accepted.impact.chats.map(({ sessionId }) => ({
                sessionId,
                agent: null,
                worktreeId: null,
                title: null
              })),
              terminalPtyIds: accepted.impact.terminalPtyIds,
              plainSshTerminals: (accepted.impact.plainSshTerminals ?? []).map(({ targetId }) => ({
                targetId,
                label: null
              }))
            }
          }
  }
}

export function canLockPlan(): boolean {
  try {
    return !!navigator.locks
  } catch {
    return false
  }
}

const WAITS_BEAT_MS = 60_000
// One computer at a time: the others are reached through the one that serves the page.
let line: Promise<void> = Promise.resolve()
let inLine = 0

function enqueue(
  hostId: string,
  plan: ComputerUpdatePlan,
  signal: AbortSignal,
  work: () => Promise<void>
): Promise<void> {
  // The plan's time runs from its turn; kept fresh meanwhile, so a page loaded again still has it.
  const restartsClock = () => {
    if (!signal.aborted && planExists(hostId)) {
      plan.startedAt = Date.now()
      writePlan(hostId, plan)
    }
  }
  const waiting = inLine > 0 ? setInterval(restartsClock, WAITS_BEAT_MS) : null
  if (waiting !== null) {
    signal.addEventListener('abort', () => clearInterval(waiting), { once: true })
  }
  inLine += 1
  const turn = line.then(async () => {
    if (waiting !== null) {
      clearInterval(waiting)
      restartsClock()
    }
    try {
      if (!signal.aborted) {
        await work()
      }
    } finally {
      inLine -= 1
    }
  })
  line = turn.catch(() => {})
  return turn
}

// A tab resuming an update waits for its owner to close. A second press never queues another install.
export async function ownPlan(
  hostId: string,
  fresh: ComputerUpdatePlan | null,
  run: (plan: ComputerUpdatePlan, signal: AbortSignal) => Promise<void>
): Promise<boolean | 'lost'> {
  const owner = new AbortController()
  let running = false
  const take = async (lock: Lock | null) => {
    if (!lock || owner.signal.aborted) {
      return false
    }
    const plan = readPlan(hostId) ?? fresh
    if (!plan) {
      writePlan(hostId, null)
      return false
    }
    writePlan(hostId, plan)
    if (!planExists(hostId)) {
      throw new Error('Update plan unavailable')
    }
    running = true
    await enqueue(hostId, plan, owner.signal, () => run(plan, owner.signal))
    return true
  }
  try {
    return await navigator.locks.request(keyOf(hostId), { ifAvailable: fresh !== null }, take)
  } catch (error) {
    // WebKit can release a suspended page's lock without cancelling its callback.
    if (running || (error instanceof DOMException && error.name === 'AbortError')) {
      return 'lost'
    }
    throw error
  } finally {
    owner.abort()
  }
}
