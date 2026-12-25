import { delayUnlessAborted } from '../../../../../../../shared/concurrency/abort-aware-delay'
import {
  isDirectUserPairedRuntimeEnvironment,
  type PublicKnownRuntimeEnvironment
} from '../../../../../../../shared/remote-runtime/host-catalog/runtime-environments'
import { RuntimeRpcCallError } from '@/runtime/rpc/calls/runtime-rpc-result'

const RECHECK_DELAYS_MS = [1_000, 2_000, 4_000, 8_000]

/** The dial failed or nothing answered; every other refusal is the host's own and stands. */
const UNREACHED_CODES: ReadonlySet<string> = new Set([
  'remote_runtime_unavailable',
  'runtime_timeout',
  'runtime_unavailable'
])

// Why an accessor, not an import of the store: sends load from inside store slices.
let readKnownEnvironments: () => readonly PublicKnownRuntimeEnvironment[] = () => []

export function registerSendContactEnvironments(
  read: () => readonly PublicKnownRuntimeEnvironment[]
): void {
  readKnownEnvironments = read
}

/** Main repeats its last failure for up to a minute unless forced to dial. Managed, Connect and
 *  Relay hosts own their recovery, so a forced check there would bypass their backoff. */
async function dialDirectHost(environmentId: string): Promise<void> {
  const environment = readKnownEnvironments().find((entry) => entry.id === environmentId)
  if (environment && isDirectUserPairedRuntimeEnvironment(environment)) {
    await window.api.runtimeEnvironments
      .getStatus({ selector: environmentId, force: true })
      .catch(() => undefined)
  }
}

/** Repeats a send's read-only preparation while its host is out of contact, until the send is
 *  abandoned. Never pass a write: a lost answer to one is not proof that it did not happen. */
export async function prepareSendWhenHostAnswers<T>(args: {
  environmentId: string
  prepare: () => Promise<T>
  signal: AbortSignal
  abandoned: () => boolean
}): Promise<T> {
  for (let failures = 0; ; failures += 1) {
    try {
      return await args.prepare()
    } catch (error) {
      if (!(error instanceof RuntimeRpcCallError) || !UNREACHED_CODES.has(error.code)) {
        throw error
      }
      await delayUnlessAborted(
        RECHECK_DELAYS_MS[Math.min(failures, RECHECK_DELAYS_MS.length - 1)],
        args.signal
      )
      if (args.abandoned()) {
        throw error
      }
      await dialDirectHost(args.environmentId)
      if (args.abandoned()) {
        throw error
      }
    }
  }
}
