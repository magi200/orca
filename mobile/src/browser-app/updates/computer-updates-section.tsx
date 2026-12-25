import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { loadHosts, peekHosts } from '../../host-catalog/host-store'
import type { HostProfile } from '../../host-catalog/host-profile'
import { canUpdateOrcaFromPhone } from '../../host-descriptors/host-orca-update-support'
import type { HostOrcaUpdate } from '../../host-screen/identity/updates/host-orca-update'
import { offeredOrcaVersion } from '../../host-screen/identity/updates/host-orca-update-snapshot'
import { useHostOrcaUpdate } from '../../host-screen/identity/updates/use-host-orca-update'
import { ListRow } from '../../components/list/ListGroup'
import { SettingsSection } from '../../settings/settings-screen-frame'
import { startRuntimeStatusProbe } from '../../transport/connection/runtime-status-probe'
import { useAllHostClients } from '../../transport/connection/use-all-host-clients'
import type { HostStatusReply } from '../../transport/hosts/host-status-reply-schema'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import { hasReachedAppVersion } from '../../../../src/shared/app-lifecycle/identity/app-version'
import { appSession } from '../app-session'
import { TextButton } from '../text-button'
import { useWebAppCopy, type WebAppCopy } from '../web-app-copy'
import {
  computerUpdateState,
  subscribeComputerUpdates,
  updateRuns,
  type ComputerUpdateState
} from './computer-update-state'
import { canLockPlan } from './computer-update-plan'
import { checkComputer } from './computer-update-check'
import { ComputerUpdateSheet } from './computer-update-sheet'

export function useComputerUpdateState(hostId: string): ComputerUpdateState | null {
  return useSyncExternalStore(subscribeComputerUpdates, () => computerUpdateState(hostId))
}

/** Each computer's OrcaVIP version, whether a newer one is out, and the button that installs it. */
export function ComputerUpdatesSection() {
  const copy = useWebAppCopy()
  const [hosts, setHosts] = useState<HostProfile[]>(() => peekHosts() ?? [])
  useEffect(() => {
    void loadHosts().then(setHosts)
  }, [])
  const hostIds = useMemo(() => hosts.map(({ id }) => id), [hosts])
  const clients = useAllHostClients(hostIds)
  if (hosts.length === 0) {
    return null
  }
  return (
    <SettingsSection title={copy('updatesTitle')} footer={copy('updatesNote')}>
      {hosts.map((host) => {
        const live = clients.find(({ hostId }) => hostId === host.id)
        return (
          <ComputerUpdateRow
            key={host.id}
            hostId={host.id}
            name={host.personalName ?? host.name}
            client={live?.state === 'connected' ? live.client : null}
          />
        )
      })}
    </SettingsSection>
  )
}

function ComputerUpdateRow({
  hostId,
  name,
  client
}: {
  hostId: string
  name: string
  client: RpcClient | null
}) {
  const copy = useWebAppCopy()
  const update = useHostOrcaUpdate(hostId)
  const run = useComputerUpdateState(hostId)
  const [status, setStatus] = useState<HostStatusReply | null>(null)
  const [checking, setChecking] = useState(false)
  const [open, setOpen] = useState(false)
  useEffect(
    () => (client ? startRuntimeStatusProbe(client, (next) => next && setStatus(next)) : undefined),
    [client]
  )
  // Older computers, and a page opened by a pairing link, can't be updated from here.
  const updatable =
    canLockPlan() &&
    appSession().login !== null &&
    canUpdateOrcaFromPhone(status?.capabilities ?? [], status?.remoteUpdateSupport)
  const look = (force: boolean) => {
    if (client && updatable && !updateRuns(hostId)) {
      setChecking(true)
      void checkComputer(client, hostId, force).finally(() => setChecking(false))
    }
  }
  useEffect(() => look(false), [client, updatable, hostId])

  const now = update.snapshot?.appVersion ?? status?.appVersion ?? ''
  const offered = offeredOrcaVersion(update.snapshot)
  const next = offered !== null && !hasReachedAppVersion(now, offered) ? offered : null
  const line = run
    ? stageLine(run, update, copy)
    : client === null
      ? copy('computerAway')
      : status === null
        ? copy('stageChecking')
        : !updatable
          ? [now, copy('updateByHand')].filter(Boolean).join(' · ')
          : next
            ? copy('versionOut', { now, next })
            : copy(versionLineKey(update, checking), { now })
  const canStart = client !== null && updatable && next !== null
  return (
    <>
      <ListRow
        title={name}
        subtitle={line}
        subtitleLines={3}
        busy={checking && !run}
        onPress={run || canStart ? () => setOpen(true) : updatable ? () => look(true) : undefined}
        accessory={
          !run && canStart ? (
            <TextButton
              accent
              label={copy('update')}
              accessibilityLabel={`${copy('update')}: ${name}`}
              onPress={() => setOpen(true)}
            />
          ) : null
        }
      />
      <ComputerUpdateSheet
        visible={open}
        hostId={hostId}
        name={name}
        connected={client !== null}
        onClose={() => setOpen(false)}
      />
    </>
  )
}

function versionLineKey(update: HostOrcaUpdate, checking: boolean) {
  const status = update.snapshot?.status
  if (checking || status === undefined || status.state === 'checking') {
    return 'versionChecking'
  }
  if (status.state === 'not-available') {
    return status.delayedUpdate ? 'versionHeld' : 'versionNewest'
  }
  return 'versionUnknown'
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
