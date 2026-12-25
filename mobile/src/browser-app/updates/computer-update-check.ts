import { updaterCheck } from '../../host-screen/identity/updates/host-orca-update-operations'
import {
  readHostOrcaUpdate,
  readHostOrcaUpdateState
} from '../../host-screen/identity/updates/host-orca-update'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import { updateRuns } from './computer-update-state'

const CHECK_EVERY_MS = 10 * 60_000
const LOOK_AGAIN_MS = 1_500
const LOOKS = 30

const checkedAt = new Map<string, number>()

/** Reads where a computer's updater stands and, not more than every ten minutes, has it look for a new
 *  release. It downloads nothing. True once the computer's answer is in. */
export async function checkComputer(
  client: RpcClient,
  hostId: string,
  force: boolean
): Promise<boolean> {
  if (updateRuns(hostId) || !(await readHostOrcaUpdate(client, hostId))) {
    return false
  }
  const read = () => readHostOrcaUpdateState(hostId).snapshot
  const state = read()?.status.state
  const waiting = state === 'available' || state === 'downloading' || state === 'downloaded'
  const recent = !force && Date.now() - (checkedAt.get(hostId) ?? -Infinity) < CHECK_EVERY_MS
  if (read()?.support.automatic !== true || waiting) {
    return true
  }
  if (!recent && state !== 'checking') {
    checkedAt.set(hostId, Date.now())
    try {
      updaterCheck.interpret(await updaterCheck.request(client, {}))
    } catch {
      checkedAt.delete(hostId)
      return false
    }
  }
  for (let look = 0; look < LOOKS && !updateRuns(hostId); look += 1) {
    if (!(await readHostOrcaUpdate(client, hostId))) {
      return false
    }
    if (read()?.status.state !== 'checking') {
      return true
    }
    await new Promise((resolve) => setTimeout(resolve, LOOK_AGAIN_MS))
  }
  return false
}
