// Takes a computer from the version it runs to the newest one, step by step, after one confirmation.
// Every step is upstream's own: the computer's updater checks, downloads, verifies and installs.
import { hasReachedAppVersion } from '../../../../src/shared/app-lifecycle/identity/app-version'
import { errorMessage } from '../../../../src/shared/errors/error-message'
import { restartImpactShown } from '../../host-screen/identity/updates/host-orca-restart-impact'
import {
  discardHostOrcaUpdate,
  downloadHostOrcaUpdate,
  forgetHostOrcaUpdates,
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
  ownPlan,
  writePlan,
  type AcceptedImpact,
  type ComputerUpdatePlan
} from './computer-update-plan'
import {
  lastingFailure,
  show,
  updateRuns,
  type Finished,
  type UpdateFailure
} from './computer-update-state'

const LOOK_AGAIN_MS = 2_000
const INSTALL_TAKES_MS = 3 * 60_000
const UPDATER_STARTS_MS = 2 * 60_000
const CHECK_TAKES_MS = 60_000
// A phone that slept past the plan's time gets this long to reach the computer again.
const LAST_LOOK_MS = 60_000
const MAX_TROUBLES = 6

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

async function takeToNewest(
  connections: RpcClientContextValue,
  hostId: string,
  plan: ComputerUpdatePlan,
  signal: AbortSignal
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
  let overdueSince: number | null = null
  // Any step may find the plan gone: this browser was signed out, or the computer taken away.
  while (!signal.aborted && planExists(hostId)) {
    const overdue = Date.now() - plan.startedAt > PLAN_LASTS_MS
    const client = clientOf(connections, hostId)
    const reached = client && (await readHostOrcaUpdate(client, hostId))
    signal.throwIfAborted()
    if (!client || !reached) {
      if (overdue) {
        overdueSince ??= Date.now()
        if (Date.now() - overdueSince > LAST_LOOK_MS) {
          return failed('not-back')
        }
      }
      show(hostId, { at: 'away', since: Date.now() })
      await pause()
      continue
    }
    show(hostId, { at: 'working' })
    const snapshot = readHostOrcaUpdateState(hostId).snapshot!
    const { appVersion, runtimeId, status, support } = snapshot
    if (!support.automatic) {
      // It loads a moment after the computer's OrcaVIP starts.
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
      if (overdue || Date.now() - asked.at > INSTALL_TAKES_MS) {
        return failed('not-installed')
      }
      await pause()
      continue
    }

    if (overdue) {
      return asked ? { at: 'done', version: appVersion } : failed('stopped')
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
          signal.throwIfAborted()
          checkedRuntime = runtimeId
          checkedAt = Date.now()
        } catch (error) {
          signal.throwIfAborted()
          troubles += 1
          const why = lastingFailure(errorMessage(error))
          if (why || troubles > MAX_TROUBLES) {
            return failed(why ?? 'check', errorMessage(error))
          }
        }
      }
      await pause()
      continue
    }

    const ended = await takeStep(connections, hostId, plan, signal)
    signal.throwIfAborted()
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
  plan: ComputerUpdatePlan,
  signal: AbortSignal
): Promise<Finished | 'restarted' | 'trouble' | null> {
  discardHostOrcaUpdate(hostId)
  settleHostOrcaUpdate(hostId)
  await downloadHostOrcaUpdate(connections, hostId, plan.name)
  signal.throwIfAborted()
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
  let refused = false
  await restartHostOrcaUpdate(connections, hostId, () => {
    refused = true
  })
  signal.throwIfAborted()
  const { entry } = readHostOrcaUpdateState(hostId)
  if (entry?.phase === 'updated' || entry?.install) {
    // Asked for: back on the new version, or the next looks tell how it went.
    return entry.phase === 'failed' && entry.error !== 'remote_update_reconnect_timeout'
      ? troubleWith(connections, hostId, 'install')
      : 'restarted'
  }
  // Otherwise it may have been asked for with only the answer lost.
  const neverAsked =
    entry?.phase === 'downloaded' || entry?.error === 'remote_update_runtime_changed'
  if (refused || neverAsked || entry?.error === 'host_not_connected') {
    plan.asked.pop()
    writePlan(hostId, planExists(hostId) ? plan : null)
  }
  if (neverAsked) {
    return 'trouble'
  }
  return refused
    ? {
        at: 'failed',
        why: lastingFailure(entry?.error ?? null) ?? 'install',
        details: entry?.error ?? null
      }
    : troubleWith(connections, hostId, 'install')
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

function run(
  connections: RpcClientContextValue,
  hostId: string,
  fresh: ComputerUpdatePlan | null,
  ended: (state: Finished) => void
): void {
  show(hostId, { at: 'queued' })
  void ownPlan(hostId, fresh, async (plan, signal) => {
    const cancelStage = () => forgetHostOrcaUpdates((key) => key === hostId, { evenIfBusy: true })
    signal.addEventListener('abort', cancelStage)
    const holder = {}
    connections.acquire(hostId, holder)
    try {
      const end = await takeToNewest(connections, hostId, plan, signal).catch(
        (error: unknown): Finished => ({
          at: 'failed',
          why: 'stopped',
          details: errorMessage(error)
        })
      )
      if (signal.aborted) {
        return
      }
      writePlan(hostId, null)
      show(hostId, end)
      if (end) {
        ended(end)
      }
    } finally {
      signal.removeEventListener('abort', cancelStage)
      connections.release(hostId, holder)
    }
  })
    .then((ran) => {
      if (ran === 'lost') {
        show(hostId, { at: 'queued' })
        const resume = () => run(connections, hostId, null, ended)
        if (document.visibilityState === 'hidden') {
          document.addEventListener('visibilitychange', resume, { once: true })
        } else {
          setTimeout(resume, LOOK_AGAIN_MS)
        }
      } else if (!ran) {
        show(hostId, null)
      }
    })
    .catch(() => show(hostId, { at: 'failed', why: 'by-hand', details: null }))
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
  run(connections, hostId, newPlan(name, accepted), ended)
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
  run(connections, hostId, null, ended)
}
