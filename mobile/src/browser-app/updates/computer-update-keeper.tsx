import { useEffect } from 'react'
import { browserHostIdOf } from '../../mobile-web-shell/browser-shell/browser-shell-pairing'
import { useRpcClientContext } from '../../transport/connection/client-context'
import { offeredComputers } from '../computer-list'
import { loadNewBuildIfSafe } from '../newer-build'
import { resumeComputerUpdate } from './computer-update'

/** The computer that serves the page now has a newer page too. */
export function computerUpdateEnded(hostId: string): void {
  if (hostId === browserHostIdOf(null)) {
    void loadNewBuildIfSafe()
  }
}

/** Carries on updates that were under way when the page was loaded again. */
export function ComputerUpdateKeeper(): null {
  const connections = useRpcClientContext()
  useEffect(() => {
    for (const { hostId } of offeredComputers()) {
      resumeComputerUpdate(connections, hostId, () => computerUpdateEnded(hostId))
    }
  }, [connections])
  return null
}
