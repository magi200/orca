// Takes a computer from the version it runs to the newest one, step by step, after one confirmation.
// Every step is upstream's own: the computer's updater checks, downloads, verifies and installs.
import { hasReachedAppVersion } from '../../../../src/shared/app-lifecycle/identity/app-version'
import { restartImpactShown } from '../../host-screen/identity/updates/host-orca-restart-impact'
import {
  discardHostOrcaUpdate,
  downloadHostOrcaUpdate,
  readHostOrcaUpdate,
  readHostOrcaUpdateState,
  restartHostOrcaUpdate,
  settleHostOrcaUpdate
} from '../../host-screen/identity/updates/host-orca-update'
import { updaterCheck } from '../../host-screen/identity/updates/host-orca-update-operations'
import { offeredOrcaVersion } from '../../host-screen/identity/updates/host-orca-update-snapshot'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import type { RpcClientContextValue } from '../../transport/connection/rpc-client-context-contract'
import {
  newPlan,
  PLAN_LASTS_MS,
  planExists,
  readPlan,
  writePlan,
  type AcceptedImpact,
  type ComputerUpdatePlan
} from './computer-update-plan'

const LOOK_AGAIN_MS = 2_000
const INSTALL_TAKES_MS = 3 * 60_000
const UPDATER_STARTS_MS = 2 * 60_000
const CHECK_TAKES_MS = 60_000
const MAX_TROUBLES = 6

export type UpdateFailure =
  | 'by-hand'
  | 'policy'
  | 'refused'
  | 'check'
  | 'download'
  | 'install'
  | 'not-installed'
  | 'not-back'
  | 'stopped'

export type ComputerUpdateState =
  | { at: 'queued' }
  /** Under way; upstream's entry for the computer says which stage. */
  | { at: 'working' }
  | { at: 'away'; since: number }
  | { at: 'ask-again' }
  | { at: 'failed'; why: UpdateFailure; details: string | null }
  | { at: 'done'; version: string }
  | { at: 'current'; version: string; held: boolean }

type Finished = Extract<ComputerUpdateState, { at: 'ask-again' | 'failed' | 'done' | 'current' }>

const states = new Map<string, ComputerUpdateState>()
const listeners = new Set<() => void>()

export const computerUpdateState = (hostId: string): ComputerUpdateState | null =>
  states.get(hostId) ?? null

export function subscribeComputerUpdates(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function show(hostId: string, state: ComputerUpdateState | null): void {
  if (states.get(hostId)?.at === state?.at && state?.at !== 'failed') {
    return
  }
  if (state) {
    states.set(hostId, state)
  } else {
    states.delete(hostId)
  }
  for (const listener of listeners) {
    listener()
  }
}

export const updateRuns = (hostId: string): boolean => {
  const at = states.get(hostId)?.at
  return at === 'queued' || at === 'working' || at === 'away'
}

/** Forgets how the last update ended, once the person has read it. */
export function settleComputerUpdate(hostId: string): void {
  if (!updateRuns(hostId)) {
    settleHostOrcaUpdate(hostId)
    discardHostOrcaUpdate(hostId)
    show(hostId, null)
  }
}

const pause = () => new Promise((resolve) => setTimeout(resolve, LOOK_AGAIN_MS))

const clientOf = (connections: RpcClientContextValue, hostId: string): RpcClient | null =>
  connections.getState(hostId) === 'connected'
    ? (connections.getAllClients().find((entry) => entry.hostId === hostId)?.client ?? null)
    : null

const textOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))

/** Failures no further try will change. */
function lastingFailure(error: string | null): UpdateFailure | null {
  switch (error) {
    case 'remote_update_manual_required':
      return 'by-hand'
    case 'remote_update_policy_blocked':
    case 'remote_update_server_policy_blocked':
      return 'policy'
    case null:
    default:
      return null
  }
}

async function takeToNewest(
  connections: RpcClientContextValue,
  hostId: string,
  plan: ComputerUpdatePlan
): Promise<Finished | null> {
  const failed = (why: UpdateFailure, details: string | null = null): Finished => ({
    at: 'failed',
    why,
    details
  })
  let checkedRuntime: string | null = null
  let checkedAt = 0
  let updaterMissingSince: number | null = null
  let troubles = 0
  // Any step may find the plan gone: this browser was signed out, or the computer taken away.
  while (planExists(hostId)) {
    if (Date.now() - plan.startedAt > PLAN_LASTS_MS) {
      return failed(states.get(hostId)?.at === 'away' ? 'not-back' : 'stopped')
    }
    const client = clientOf(connections, hostId)
    if (!client || !(await readHostOrcaUpdate(client, hostId))) {
      show(hostId, { at: 'away', since: Date.now() })
      await pause()
      continue
    }
    show(hostId, { at: 'working' })
    const snapshot = readHostOrcaUpdateState(hostId).snapshot!
    const { appVersion, runtimeId, status, support } = snapshot
    if (!support.automatic) {
      // It loads a moment after the computer's Orca starts.
      updaterMissingSince ??= Date.now()
      if (
        support.reason !== 'updater-unavailable' ||
        Date.now() - updaterMissingSince > UPDATER_STARTS_MS
      ) {
        return failed(support.reason.includes('policy') ? 'policy' : 'by-hand')
      }
      await pause()
      continue
    }
    updaterMissingSince = null

    const asked = plan.asked.at(-1)
    if (asked && !hasReachedAppVersion(appVersion, asked.version)) {
      if (status.state === 'error') {
        return failed('install', status.message)
      }
      if (Date.now() - asked.at > INSTALL_TAKES_MS) {
        return failed('not-installed')
      }
      await pause()
      continue
    }

    const offered = offeredOrcaVersion(snapshot)
    if (offered === null || hasReachedAppVersion(appVersion, offered)) {
      if (checkedRuntime === runtimeId) {
        if (status.state === 'not-available') {
          return asked
            ? { at: 'done', version: appVersion }
            : { at: 'current', version: appVersion, held: status.delayedUpdate !== undefined }
        }
        if (status.state === 'error') {
          return failed('check', status.message)
        }
        if (Date.now() - checkedAt > CHECK_TAKES_MS) {
          return failed('check')
        }
      } else if (status.state !== 'checking') {
        try {
          updaterCheck.interpret(await updaterCheck.request(client, {}))
          checkedRuntime = runtimeId
          checkedAt = Date.now()
        } catch (error) {
          troubles += 1
          const why = lastingFailure(textOf(error))
          if (why || troubles > MAX_TROUBLES) {
            return failed(why ?? 'check', textOf(error))
          }
        }
      }
      await pause()
      continue
    }

    const ended = await takeStep(connections, hostId, plan)
    if (ended === 'trouble') {
      troubles += 1
      if (troubles > MAX_TROUBLES) {
        return failed('stopped', readHostOrcaUpdateState(hostId).entry?.error)
      }
      await pause()
    } else if (ended === 'restarted') {
      troubles = 0
      checkedRuntime = null
    } else if (ended) {
      return ended
    }
  }
  return null
}

/** Downloads what the computer offers and restarts it onto that. */
async function takeStep(
  connections: RpcClientContextValue,
  hostId: string,
  plan: ComputerUpdatePlan
): Promise<Finished | 'restarted' | 'trouble' | null> {
  discardHostOrcaUpdate(hostId)
  settleHostOrcaUpdate(hostId)
  await downloadHostOrcaUpdate(connections, hostId, plan.name)
  const downloaded = readHostOrcaUpdateState(hostId)
  if (downloaded.entry?.phase !== 'downloaded' || !downloaded.entry.targetVersion) {
    return troubleWith(connections, hostId, 'download')
  }
  const impact = downloaded.impact
  if (!impact || impact.state === 'loading' || !restartImpactShown(plan.accepted, impact)) {
    return { at: 'ask-again' }
  }
  if (!planExists(hostId)) {
    return null
  }
  const step = { version: downloaded.entry.targetVersion, at: Date.now() }
  plan.asked.push(step)
  writePlan(hostId, plan)
  await restartHostOrcaUpdate(connections, hostId)
  const { entry } = readHostOrcaUpdateState(hostId)
  if (entry?.phase === 'updated' || entry?.install) {
    // Asked for: back on the new version, or the next looks tell how it went.
    return entry.phase === 'failed' && entry.error !== 'remote_update_reconnect_timeout'
      ? troubleWith(connections, hostId, 'install')
      : 'restarted'
  }
  // It may have been asked for with only the answer lost, unless no connection was there to ask over.
  if (entry?.phase === 'downloaded' || entry?.error === 'host_not_connected') {
    plan.asked.pop()
    writePlan(hostId, planExists(hostId) ? plan : null)
  }
  return entry?.phase === 'downloaded' ? 'trouble' : troubleWith(connections, hostId, 'install')
}

/** Tells the computer's own failure from a connection that dropped, which is only tried again. */
async function troubleWith(
  connections: RpcClientContextValue,
  hostId: string,
  stage: 'download' | 'install'
): Promise<Finished | 'trouble'> {
  const error = readHostOrcaUpdateState(hostId).entry?.error ?? null
  const lasting = lastingFailure(error)
  if (lasting) {
    return { at: 'failed', why: lasting, details: null }
  }
  const client = clientOf(connections, hostId)
  const reached = client !== null && (await readHostOrcaUpdate(client, hostId))
  return reached && readHostOrcaUpdateState(hostId).snapshot?.status.state === 'error'
    ? { at: 'failed', why: stage, details: error }
    : 'trouble'
}

// One computer at a time: the others are reached through the one that serves the page.
let line: Promise<void> = Promise.resolve()

function run(
  connections: RpcClientContextValue,
  hostId: string,
  plan: ComputerUpdatePlan,
  ended: (state: Finished) => void
): void {
  show(hostId, { at: 'queued' })
  line = line.then(async () => {
    const holder = {}
    connections.acquire(hostId, holder)
    try {
      const end = await takeToNewest(connections, hostId, plan).catch(
        (error: unknown): Finished => ({ at: 'failed', why: 'stopped', details: textOf(error) })
      )
      writePlan(hostId, null)
      show(hostId, end)
      if (end) {
        ended(end)
      }
    } finally {
      connections.release(hostId, holder)
    }
  })
}

/** Starts on the person's press; more presses while it runs change nothing. */
export function startComputerUpdate(
  connections: RpcClientContextValue,
  hostId: string,
  name: string,
  accepted: AcceptedImpact,
  ended: (state: Finished) => void
): void {
  if (updateRuns(hostId)) {
    return
  }
  const plan = newPlan(name, accepted)
  writePlan(hostId, plan)
  run(connections, hostId, plan, ended)
}

/** Carries on after the page was loaded again. */
export function resumeComputerUpdate(
  connections: RpcClientContextValue,
  hostId: string,
  ended: (state: Finished) => void
): void {
  if (updateRuns(hostId) || !planExists(hostId)) {
    return
  }
  const plan = readPlan(hostId)
  if (plan) {
    run(connections, hostId, plan, ended)
  } else {
    writePlan(hostId, null)
  }
}
