import { useSyncExternalStore } from 'react'
import type { HostOrcaUpdate } from '../../host-screen/identity/updates/host-orca-update'
import type { WebAppCopy } from '../web-app-copy'
import {
  computerUpdateState,
  subscribeComputerUpdates,
  type ComputerUpdateState
} from './computer-update-state'

export function useComputerUpdateState(hostId: string): ComputerUpdateState | null {
  return useSyncExternalStore(subscribeComputerUpdates, () => computerUpdateState(hostId))
}

export function stageLine(
  run: ComputerUpdateState,
  { entry, snapshot }: HostOrcaUpdate,
  copy: WebAppCopy
): string {
  switch (run.at) {
    case 'queued':
      return copy('stageQueued')
    case 'away':
      return copy('stageAway')
    case 'ask-again':
      return copy('stageAskAgain')
    case 'failed':
      return copy('stageFailed')
    case 'done':
      return copy('stageDone', { now: run.version })
    case 'current':
      return copy('stageCurrent')
    case 'working': {
      const next = entry?.targetVersion ?? ''
      if (entry?.phase === 'downloading') {
        return copy('stageDownloading', { next, percent: Math.round(entry.progress ?? 0) })
      }
      if (entry?.phase === 'restarting' || entry?.phase === 'downloaded') {
        return copy('stageInstalling', { next })
      }
      return entry?.phase === 'updated'
        ? copy('stageReconnected', { now: snapshot?.appVersion ?? '' })
        : copy('stageChecking')
    }
  }
}
