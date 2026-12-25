// How each computer's update stands, as every screen shows it.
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

export type Finished = Extract<
  ComputerUpdateState,
  { at: 'ask-again' | 'failed' | 'done' | 'current' }
>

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

/** Tells every screen; a state that only repeats itself is not news. */
export function show(hostId: string, state: ComputerUpdateState | null): void {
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

/** Failures no further try will change. */
export function lastingFailure(error: string | null): UpdateFailure | null {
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

const INSTALL_REFUSALS: ReadonlySet<string> = new Set([
  'remote_update_manual_required',
  'remote_update_policy_blocked',
  'remote_update_server_policy_blocked',
  'remote_update_version_mismatch',
  'remote_update_not_available',
  'remote_update_not_downloaded'
])

/** The computer said no to the install, so nothing was started there. */
export const refusedInstall = (error: string | null): boolean =>
  error !== null && INSTALL_REFUSALS.has(error)
